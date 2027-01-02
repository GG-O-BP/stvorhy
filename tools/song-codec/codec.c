// SPDX-License-Identifier: MPL-2.0
#include <stdint.h>
#include <string.h>
#define ZSTD_STATIC_LINKING_ONLY
#include "zstd.h"

#if defined(__wasm__)
#define EXPOSE(name) __attribute__((export_name(#name)))
#else
#define EXPOSE(name)
#define input stv_codec_input
#define output stv_codec_output
#endif
#define BLOCK (4u * 1024 * 1024)
static _Alignas(8) uint8_t src[BLOCK + 8], dst[BLOCK + 8], workspace[1024 * 1024];

EXPOSE(input) uint8_t *input(void) { return src; }
EXPOSE(output) uint8_t *output(void) { return dst; }

EXPOSE(compress) unsigned pack_zstd(unsigned length) {
    if (!length || length > BLOCK) return 0;
    ZSTD_CCtx *c = ZSTD_initStaticCCtx(workspace, sizeof workspace);
    if (!c) return 0;
    size_t n = ZSTD_compressCCtx(c, dst, length, src, length, 1);
    return ZSTD_isError(n) ? 0 : n;
}

EXPOSE(decompress) unsigned unpack_zstd(unsigned length, unsigned size) {
    if (!length || length > BLOCK || !size || size > BLOCK ||
        ZSTD_getFrameContentSize(src, length) != size ||
        ZSTD_findFrameCompressedSize(src, length) != length) return 0;
    ZSTD_DCtx *d = ZSTD_initStaticDCtx(workspace, sizeof workspace);
    return d && ZSTD_decompressDCtx(d, dst, size, src, length) == size ? size : 0;
}

// A lossless variant of dynamic positional alignment (Heydari, 2026,
// arXiv:2611.00732). Align significands to the frame's greatest exponent,
// predict only the signed integral part and keep every remaining bit.
// Short partitions choose between the original fixed-width layout and
// bounded Rice codes. Both share the same prediction history and float tail.
#define FRAME 1024
#define GROUP 64
#define LEGACY_GROUP 32
#define LPC_WARMUP 5
#define MIN(a,b) ((a) < (b) ? (a) : (b))

static inline uint32_t mask(unsigned n) { return ((uint64_t)1 << n) - 1; }
static inline uint32_t zigzag(uint32_t v) { return (v << 1) ^ -(v >> 31); }
static inline uint32_t magnitude(uint32_t v) { return v >> 31 ? -v : v; }
static inline unsigned exponent(uint32_t v) { return (v >> 23) & 255; }
static inline unsigned tail(uint32_t mag) { return mag ? __builtin_clz(mag) - 8 : 32; }

// The buffers include 8 padding bytes for the unaligned last word.
// Write up to 56 bits at a time, least significant bit first.
typedef struct { unsigned pos, used; uint64_t pending; } Writer;
static inline void put(Writer *w, uint64_t x, unsigned n) {
    w->pending |= x << w->used;
    w->used += n;
    memcpy(dst + w->pos, &w->pending, 8);
    w->pos += w->used / 8;
    w->pending >>= w->used & ~7u;
    w->used &= 7;
}

static inline uint64_t peek(unsigned bit) {
    uint64_t v;
    memcpy(&v, src + (bit >> 3), 8);
    return v >> (bit & 7);
}
static inline uint32_t get(unsigned *bit, unsigned n) {
    uint64_t v = peek(*bit);
    *bit += n;
    return v & mask(n);
}

// Fit a short linear predictor to first differences. Only the encoder
// estimates coefficients. The stream carries signed Q8 integers so all
// decoders reconstruct exactly, independent of floating-point arithmetic.
typedef struct { int32_t c[4]; } Predictor;
static int fit(Predictor *p, const uint32_t *high, unsigned n) {
    if (n < 256) return 0;
    int64_t r[5] = {0};
    int32_t d1 = 0, d2 = 0, d3 = 0, d4 = 0;
    for (unsigned i = 1; i < n; i++) {
        int64_t d = (int32_t)(high[i] - high[i-1]);
        r[0] += d*d;
        r[1] += d*d1;
        r[2] += d*d2;
        r[3] += d*d3;
        r[4] += d*d4;
        d4 = d3; d3 = d2; d2 = d1; d1 = (int32_t)d;
    }
    if (!r[0]) return 0;
    double error = r[0], a[4] = {0};
    // Levinson-Durbin recursion on the autocorrelation sequence.
    for (unsigned i = 0; i < 4; i++) {
        double cross = r[i+1];
        for (unsigned j = 0; j < i; j++) cross -= a[j]*r[i-j];
        double gain = cross / error;
        if (!(gain > -1 && gain < 1)) return 0;
        double prev[4];
        memcpy(prev, a, sizeof a);
        for (unsigned j = 0; j < i; j++) a[j] -= gain*prev[i-1-j];
        a[i] = gain;
        error *= 1 - gain*gain;
    }
    if (error > 0.98 * r[0]) return 0;
    for (unsigned j = 0; j < 4; j++) {
        p->c[j] = (int32_t)(a[j]*256 + (a[j] < 0 ? -0.5 : 0.5));
        if (zigzag(p->c[j]) >= 4096) return 0;
    }
    return 1;
}
static inline uint32_t predict(Predictor p, uint32_t d1, uint32_t d2, uint32_t d3, uint32_t d4) {
    int64_t v = (int64_t)p.c[0]*(int32_t)d1 + (int64_t)p.c[1]*(int32_t)d2 +
                (int64_t)p.c[2]*(int32_t)d3 + (int64_t)p.c[3]*(int32_t)d4;
    v = (v + 128) >> 8;
    // A difference of two signed 24-bit magnitudes fits in 25 bits.
    return v > 0x1ffffff ? 0x1ffffff : v < -0x1ffffff ? -0x1ffffff : v;
}

// Peak 255 was reserved in STVS 1. In STVS 2 it introduces four 12-bit
// coefficients, then a normal peak and flags. Give the first five samples
// a short partition so predictor startup doesn't inflate the next 64.
static inline unsigned partition(int lpc, unsigned g, unsigned n) {
    if (lpc && !g) return LPC_WARMUP;
    return MIN(n - g, lpc ? GROUP : LEGACY_GROUP);
}

EXPOSE(align) unsigned pack_float(unsigned length) {
    if (!length || length > BLOCK || length % 4) return 0;
    Writer w = {0};
    uint32_t raw[FRAME], high[FRAME];
    for (unsigned start = 0; start < length; start += FRAME * 4) {
        unsigned n = MIN((length - start) / 4, FRAME);
        memcpy(raw, src + start, n * 4);
        unsigned peak = 0;
        for (unsigned i = 0; i < n; i++) {
            unsigned e = exponent(raw[i]);
            if (e > peak && e < 255) peak = e;
        }
        uint32_t common = 0, extra = 0, escapes = 0;
        for (unsigned i = 0; i < n; i++) {
            uint32_t u = raw[i];
            unsigned e = exponent(u), shift = peak - e;
            uint32_t m = e && shift < 24 ? ((u & 0x7fffff) | 0x800000) >> shift : 0;
            high[i] = u >> 31 ? -m : m;
            common |= m;
            if (m) extra |= u & mask(shift);
            else escapes |= u;
        }
        // Shared trailing zeros are especially common for PCM16 and PCM24.
        unsigned trim = common ? __builtin_ctz(common) : 0;
        if (w.pos + 10 >= length) return 0;
        Predictor p = {0};
        int lpc = common && fit(&p, high, n);
        if (lpc) {
            put(&w, 255, 8);
            for (unsigned j = 0; j < 4; j++) put(&w, zigzag(p.c[j]), 12);
        }
        put(&w, peak, 8);
        // Silent regions can contain both positive and negative zeros.
        unsigned literals = (escapes & 0x7fffffff) ? 32 : (escapes >> 31);
        put(&w, trim | (extra ? 128 : 0) | (literals == 32 ? 64 : literals << 5), 8);
        uint32_t prev = 0, delta = 0, d2 = 0, d3 = 0, d4 = 0;
        for (unsigned g = 0; g < n;) {
            uint32_t first[GROUP], second[GROUP], third[GROUP], linear[GROUP];
            uint64_t a = 0, b = 0, c = 0, cost = lpc ? 0 : UINT64_MAX;
            unsigned count = partition(lpc, g, n);
            for (unsigned j = 0; j < count; j++) {
                uint32_t x = (int32_t)high[g+j] >> trim;
                uint32_t d = x - prev;
                a += first[j] = zigzag(d);
                b += second[j] = zigzag(d - delta);
                c += third[j] = zigzag(d - 2*delta + d2);
                if (lpc) cost += linear[j] = zigzag(d - predict(p, delta, d2, d3, d4));
                prev = x;
                d4 = d3; d3 = d2; d2 = delta;
                delta = d;
            }
            // Minimise total folded residual, so one transient needn't
            // dictate the predictor for all the other samples.
            uint64_t best = MIN(MIN(a, b), MIN(c, cost));
            unsigned order = best == a ? 0 : best == b ? 1 : best == c ? 2 : 3;
            uint32_t *codes = order == 0 ? first : order == 1 ? second : order == 2 ? third : linear;
            uint32_t bits = 0;
            for (unsigned j = 0; j < count; j++) bits |= codes[j];
            unsigned width = bits ? 32 - __builtin_clz(bits) : 0;
            // Estimate k from the mean. Limit each quotient to 31 so
            // decoding is a single trailing-zero count even on corrupt data.
            unsigned mean = lpc ? best / GROUP : best / LEGACY_GROUP;
            unsigned k = mean ? 31 - __builtin_clz(mean) : 0;
            if (width > k + 5) k = width - 5;
            unsigned rice = count >= 24 && k + 1 < width;
            put(&w, (rice ? 32 + k : width) | (order << 6), 8);
            for (unsigned j = 0; j < count; j++) {
                if (w.pos + 12 >= length) return 0;
                uint64_t word = codes[j];
                unsigned len = width;
                if (rice) {
                    unsigned q = codes[j] >> k;
                    word = ((word & mask(k)) * 2 + 1) << q;
                    len = q + 1 + k;
                }
                if (extra && high[g+j]) {
                    unsigned low = peak - exponent(raw[g+j]);
                    uint64_t remainder = raw[g+j] & mask(low);
                    if (len + low <= 56) {
                        word |= remainder << len;
                        len += low;
                    } else {
                        put(&w, word, len);
                        word = remainder;
                        len = low;
                    }
                }
                put(&w, word, len);
                if (literals && !high[g+j])
                    put(&w, literals == 32 ? raw[g+j] : raw[g+j] >> 31, literals);
            }
            g += count;
        }
    }
    return w.pos + (w.used != 0);
}

EXPOSE(unalign) unsigned unpack_float(unsigned length, unsigned size) {
    if (!length || length > BLOCK || !size || size > BLOCK || size % 4) return 0;
    unsigned bit = 0;
    for (unsigned start = 0; start < size; start += FRAME * 4) {
        unsigned n = MIN((size - start) / 4, FRAME);
        if (bit + 16 > length * 8) return 0;
        unsigned peak = get(&bit, 8);
        int lpc = peak == 255;
        Predictor p = {0};
        if (lpc) {
            if (n < LPC_WARMUP || bit + 64 > length * 8) return 0;
            for (unsigned j = 0; j < 4; j++) {
                uint32_t z = get(&bit, 12);
                p.c[j] = (int32_t)((z >> 1) ^ -(z & 1));
            }
            peak = get(&bit, 8);
        }
        unsigned flags = get(&bit, 8), trim = flags & 31;
        unsigned literals = flags & 64 ? 32 : (flags >> 5) & 1;
        if (trim > 23 || peak == 255 || (flags & 96) == 96) return 0;
        uint32_t prev = 0, delta = 0, d2 = 0, d3 = 0, d4 = 0, raw[FRAME];
        for (unsigned g = 0; g < n;) {
            if (bit + 8 > length * 8) return 0;
            unsigned mode = get(&bit, 8), width = mode & 31, order = mode >> 6;
            unsigned rice = mode & 32;
            unsigned count = partition(lpc, g, n);
            if ((order == 3 && !lpc) || width > (rice ? 26 : 28) || bit + count * width > length * 8) return 0;
            for (unsigned j = 0; j < count; j++) {
                if (bit > length * 8) return 0;
                uint64_t word = peek(bit);
                uint32_t z;
                unsigned len = width;
                if (rice) {
                    if (!(uint32_t)word) return 0;
                    unsigned q = __builtin_ctz((uint32_t)word);
                    if (q + width + 1 > 56) return 0;
                    z = (q << width) | ((word >> (q + 1)) & mask(width));
                    len += q + 1;
                } else z = word & mask(width);
                bit += len;
                uint32_t prediction = order == 3 ? predict(p, delta, d2, d3, d4) :
                    order == 2 ? 2*delta - d2 : order == 1 ? delta : 0;
                uint32_t d = ((z >> 1) ^ -(z & 1)) + prediction;
                d4 = d3; d3 = d2; d2 = delta;
                delta = d;
                prev += d;
                uint32_t mag = magnitude(prev);
                if (mag > (0xffffffu >> trim)) return 0;
                mag <<= trim;
                unsigned k = tail(mag);
                if (bit > length * 8 || (mag && k >= peak)) return 0;
                if (mag) {
                    uint32_t low = 0;
                    if (flags & 128) {
                        low = (len + k <= 56 ? word >> len : peek(bit)) & mask(k);
                        bit += k;
                    }
                    raw[g+j] = (prev & 0x80000000u) | ((peak-k) << 23) |
                               ((mag << k) & 0x7fffff) | low;
                } else {
                    // Tiny values, signed zeros, NaN payloads and infinities.
                    uint32_t u = get(&bit, literals);
                    raw[g+j] = literals == 32 ? u : u << 31;
                }
            }
            g += count;
        }
        memcpy(dst + start, raw, n * 4);
    }
    return (bit + 7) / 8 == length ? size : 0;
}
