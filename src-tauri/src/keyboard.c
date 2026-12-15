// Small adapter for the Linux sequencer UAPI. The OS owns MIDI parsing and
// timestamped port notifications. No polling a device list or launching helpers.
#include <sys/ioctl.h>
#include <sound/asequencer.h>
#include <poll.h>
#include <fcntl.h>
#include <unistd.h>
#include <errno.h>
#include <stdint.h>
#include <string.h>

static int subscribe(int fd, struct snd_seq_addr from, struct snd_seq_addr to) {
    struct snd_seq_port_subscribe s = { .sender = from, .dest = to };
    if (ioctl(fd, SNDRV_SEQ_IOCTL_GET_SUBSCRIPTION, &s) >= 0) return 0;
    return ioctl(fd, SNDRV_SEQ_IOCTL_SUBSCRIBE_PORT, &s);
}

// A private sequencer client with exactly one receiver port (port 0).
int stv_keys_open(void) {
    int fd = open("/dev/snd/seq", O_RDONLY | O_NONBLOCK | O_CLOEXEC);
    if (fd < 0) return -1;
    int id = -1;
    if (ioctl(fd, SNDRV_SEQ_IOCTL_CLIENT_ID, &id) < 0) goto error;
    struct snd_seq_client_info client = { .client = id };
    if (ioctl(fd, SNDRV_SEQ_IOCTL_GET_CLIENT_INFO, &client) < 0) goto error;
    strcpy(client.name, "Stvorhy");
    client.filter |= SNDRV_SEQ_FILTER_USE_EVENT;
    memset(client.event_filter, 0, sizeof(client.event_filter));
    const uint8_t allowed[] = {
        SNDRV_SEQ_EVENT_NOTEON, SNDRV_SEQ_EVENT_NOTEOFF, SNDRV_SEQ_EVENT_CONTROLLER,
        SNDRV_SEQ_EVENT_PORT_START, SNDRV_SEQ_EVENT_PORT_CHANGE, SNDRV_SEQ_EVENT_PORT_EXIT
    };
    for (unsigned i = 0; i < sizeof(allowed); i++)
        client.event_filter[allowed[i] / 8] |= 1u << (allowed[i] % 8);
    if (ioctl(fd, SNDRV_SEQ_IOCTL_SET_CLIENT_INFO, &client) < 0) goto error;
    struct snd_seq_port_info port = {
        .addr = { id, 0 }, .name = "Stvorhy keys",
        .capability = SNDRV_SEQ_PORT_CAP_WRITE | SNDRV_SEQ_PORT_CAP_SUBS_WRITE,
        .type = SNDRV_SEQ_PORT_TYPE_APPLICATION, .midi_channels = 16
    };
    if (ioctl(fd, SNDRV_SEQ_IOCTL_CREATE_PORT, &port) < 0 || port.addr.port != 0) goto error;
    struct snd_seq_addr system = { SNDRV_SEQ_CLIENT_SYSTEM, SNDRV_SEQ_PORT_SYSTEM_ANNOUNCE };
    if (subscribe(fd, system, port.addr) == 0) return fd;
error:
    close(fd);
    return -1;
}

// Return only successfully subscribed input addresses. Never subscribe to the
// kernel's Midi Through loopback, a private/application-only port or ourselves.
int stv_keys_list(int fd, uint16_t *addresses, int size) {
    int id, n = 0;
    if (ioctl(fd, SNDRV_SEQ_IOCTL_CLIENT_ID, &id) < 0) return -1;
    struct snd_seq_addr to = { id, 0 };
    struct snd_seq_client_info c = { .client = -1 };
    unsigned caps = SNDRV_SEQ_PORT_CAP_READ | SNDRV_SEQ_PORT_CAP_SUBS_READ;
    while (n < size && ioctl(fd, SNDRV_SEQ_IOCTL_QUERY_NEXT_CLIENT, &c) == 0) {
        if (c.client == id || c.client == 0 || c.client == SNDRV_SEQ_CLIENT_DUMMY) continue;
        struct snd_seq_port_info p = { .addr = { c.client, 255 } };
        while (n < size && ioctl(fd, SNDRV_SEQ_IOCTL_QUERY_NEXT_PORT, &p) == 0) {
            if ((p.capability & caps) != caps || p.capability & SNDRV_SEQ_PORT_CAP_NO_EXPORT) continue;
            if (!(p.type & (SNDRV_SEQ_PORT_TYPE_MIDI_GENERIC | SNDRV_SEQ_PORT_TYPE_HARDWARE))) continue;
            if (subscribe(fd, p.addr, to) == 0)
                addresses[n++] = (p.addr.client << 8) | p.addr.port;
        }
    }
    return n;
}

// One fixed-length event at a time. Only note, selected controller and port
// events are forwarded. SysEx never crosses the kernel event filter.
int stv_keys_next(int fd, uint8_t out[5]) {
    struct pollfd p = { .fd = fd, .events = POLLIN };
    int res = poll(&p, 1, 100);
    if (res <= 0) return res < 0 && errno != EINTR ? -1 : 0;
    struct snd_seq_event e;
    ssize_t got = read(fd, &e, sizeof(e));
    if (got < 0 && (errno == EAGAIN || errno == EINTR)) return 0;
    if (got != sizeof(e)) return -1;
    if (e.source.client == SNDRV_SEQ_CLIENT_SYSTEM) {
        out[0] = e.data.addr.client;
        out[1] = e.data.addr.port;
        return e.type == SNDRV_SEQ_EVENT_PORT_EXIT ? 3 : 2;
    }
    out[0] = e.source.client;
    out[1] = e.source.port;
    if (e.type == SNDRV_SEQ_EVENT_NOTEON || e.type == SNDRV_SEQ_EVENT_NOTEOFF) {
        out[2] = (e.type == SNDRV_SEQ_EVENT_NOTEON ? 0x90 : 0x80) | (e.data.note.channel & 15);
        out[3] = e.data.note.note;
        out[4] = e.data.note.velocity;
        return 1;
    }
    if (e.type == SNDRV_SEQ_EVENT_CONTROLLER) {
        unsigned control = e.data.control.param;
        if (control != 64 && control != 120 && control != 121 && control != 123) return 0;
        out[2] = 0xb0 | (e.data.control.channel & 15);
        out[3] = control;
        out[4] = e.data.control.value;
        return 1;
    }
    return 0;
}
