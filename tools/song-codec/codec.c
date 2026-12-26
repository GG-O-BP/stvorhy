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
// Unlike FLAC, use short fixed-width groups for cheap decoding on mobile.
#define FRAME 1024
#define GROUP 32
#define MIN(a,b) ((a) < (b) ? (a) : (b))

static inline uint32_t mask(unsigned n) { return ((uint64_t)1 << n) - 1; }
static inline uint32_t zigzag(uint32_t v) { return (v << 1) ^ -(v >> 31); }
static inline uint32_t magnitude(uint32_t v) { return v >> 31 ? -v : v; }
static inline unsigned exponent(uint32_t v) { return (v >> 23) & 255; }
static inline unsigned tail(uint32_t mag) { return mag ? __builtin_clz(mag) - 8 : 32; }

// The buffers include 8 padding bytes for the unaligned last word.
// Each call consumes 0..32 bits, least significant bit first.
typedef struct { unsigned pos, used; uint64_t pending; } Writer;
static inline void put(Writer *w, uint32_t x, unsigned n) {
    w->pending |= (uint64_t)x << w->used;
    w->used += n;
    memcpy(dst + w->pos, &w->pending, 8);
    w->pos += w->used / 8;
    w->pending >>= w->used & ~7u;
    w->used &= 7;
}

static inline uint32_t get(unsigned *bit, unsigned n) {
    uint64_t v;
    memcpy(&v, src + (*bit >> 3), 8);
    v >>= *bit & 7;
    *bit += n;
    return v & mask(n);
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
        if (w.pos + 3 >= length) return 0;
        put(&w, peak, 8);
        // Silent regions can contain both positive and negative zeros.
        unsigned literals = (escapes & 0x7fffffff) ? 32 : (escapes >> 31);
        put(&w, trim | (extra ? 128 : 0) | (literals == 32 ? 64 : literals << 5), 8);
        uint32_t prev = 0, delta = 0, accel = 0;
        for (unsigned g = 0; g < n; g += GROUP) {
            uint32_t first[GROUP], second[GROUP], third[GROUP], a = 0, b = 0, c = 0;
            unsigned count = MIN(n - g, GROUP);
            for (unsigned j = 0; j < count; j++) {
                uint32_t x = (int32_t)high[g+j] >> trim;
                uint32_t d = x - prev;
                a |= first[j] = zigzag(d);
                b |= second[j] = zigzag(d - delta);
                c |= third[j] = zigzag(d - delta - accel);
                prev = x;
                accel = d - delta;
                delta = d;
            }
            // Pick the cheapest of first-, second- and third-order differences.
            uint32_t best = MIN(MIN(a, b), c);
            unsigned width = best ? 32 - __builtin_clz(best) : 0;
            unsigned order = best == a ? 0 : best == b ? 1 : 2;
            uint32_t *codes = order == 0 ? first : order == 1 ? second : third;
            put(&w, width | (order << 6), 8);
            for (unsigned j = 0; j < count; j++) {
                if (w.pos + 8 >= length) return 0;
                put(&w, codes[j], width);
                if (!high[g+j]) {
                    put(&w, literals == 32 ? raw[g+j] : raw[g+j] >> 31, literals);
                } else if (extra) {
                    unsigned k = tail(magnitude(high[g+j]));
                    put(&w, raw[g+j] & mask(k), k);
                }
            }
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
        unsigned peak = get(&bit, 8), flags = get(&bit, 8), trim = flags & 31;
        unsigned literals = flags & 64 ? 32 : (flags >> 5) & 1;
        if (trim > 23 || peak == 255 || (flags & 96) == 96) return 0;
        uint32_t prev = 0, delta = 0, accel = 0, raw[FRAME];
        for (unsigned g = 0; g < n; g += GROUP) {
            if (bit + 8 > length * 8) return 0;
            unsigned mode = get(&bit, 8), width = mode & 63, order = mode >> 6;
            unsigned count = MIN(n - g, GROUP);
            if (order > 2 || width > 28 || bit + count * width > length * 8) return 0;
            for (unsigned j = 0; j < count; j++) {
                if (bit > length * 8) return 0;
                uint32_t z = get(&bit, width);
                uint32_t d = ((z >> 1) ^ -(z & 1)) + (order ? delta : 0) + (order == 2 ? accel : 0);
                accel = d - delta;
                delta = d;
                prev += d;
                uint32_t mag = magnitude(prev);
                if (mag > (0xffffffu >> trim)) return 0;
                mag <<= trim;
                unsigned k = tail(mag);
                if (bit > length * 8 || (mag && k >= peak)) return 0;
                if (mag) {
                    uint32_t low = flags & 128 ? get(&bit, k) : 0;
                    raw[g+j] = (prev & 0x80000000u) | ((peak-k) << 23) |
                               ((mag << k) & 0x7fffff) | low;
                } else {
                    // Tiny values, signed zeros, NaN payloads and infinities.
                    uint32_t u = get(&bit, literals);
                    raw[g+j] = literals == 32 ? u : u << 31;
                }
            }
        }
        memcpy(dst + start, raw, n * 4);
    }
    return (bit + 7) / 8 == length ? size : 0;
}
