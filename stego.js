/**
 * Entropy Vault - Ghost Layer (Steganography)
 * EVG1 Framed UTF-8 / Encrypted LSB Steganography with CRC32 + Legacy v1 Decoder
 */

const LSBSteganography = {
    MAGIC: new Uint8Array([0x45, 0x56, 0x47, 0x31]), // "EVG1"
    FLAG_ENCRYPTED: 0x01,
    HEADER_BYTES: 9, // 4 magic + 1 flags + 4 length
    CRC_BYTES: 4,
    OVERHEAD_BYTES: 13, // 9 header + 4 CRC32
    _crcTable: null,

    /**
     * Compute IEEE 802.3 CRC-32 over a Uint8Array
     * @param {Uint8Array} bytes
     * @returns {number} Unsigned 32-bit CRC
     */
    crc32(bytes) {
        if (!this._crcTable) {
            const table = new Uint32Array(256);
            for (let i = 0; i < 256; i++) {
                let c = i;
                for (let k = 0; k < 8; k++) {
                    c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
                }
                table[i] = c >>> 0;
            }
            this._crcTable = table;
        }
        let crc = 0xFFFFFFFF;
        for (let i = 0; i < bytes.length; i++) {
            crc = this._crcTable[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
        }
        return (crc ^ 0xFFFFFFFF) >>> 0;
    },

    /**
     * Count usable 1-bit pixel slots for the given channel.
     * In blue mode, only pixels with alpha === 255 are used to prevent premultiplied alpha corruption.
     * @param {Uint8ClampedArray|Uint8Array} data
     * @param {string} channel - 'blue' or 'alpha'
     * @returns {number}
     */
    countUsableBits(data, channel = 'blue') {
        if (!data || !data.length) return 0;
        if (channel === 'alpha') {
            return Math.floor(data.length / 4);
        }
        let usable = 0;
        for (let i = 0; i + 3 < data.length; i += 4) {
            if (data[i + 3] === 255) {
                usable++;
            }
        }
        return usable;
    },

    /**
     * Calculate max payload capacity in BYTES from a usable pixel count
     * @param {number} usableBits
     * @returns {number}
     */
    calculateCapacityFromUsableBits(usableBits) {
        return Math.max(0, Math.floor(usableBits / 8) - this.OVERHEAD_BYTES);
    },

    /**
     * Calculate max payload capacity in BYTES for an image buffer
     * @param {Uint8ClampedArray|Uint8Array} data
     * @param {string} channel - 'blue' or 'alpha'
     * @returns {number}
     */
    calculateCapacity(data, channel = 'blue') {
        return this.calculateCapacityFromUsableBits(this.countUsableBits(data, channel));
    },

    /**
     * Encode UTF-8 string or raw Uint8Array payload using EVG1 format:
     * "EVG1"(4) + flags(1) + length(4 BE) + payload(N) + crc32(4 BE)
     * Bits are embedded MSB-first sequentially.
     * @param {Uint8ClampedArray} data
     * @param {Uint8Array|string} payloadInput
     * @param {string} channel - 'blue' or 'alpha'
     * @param {number} flags - bit0 = encrypted
     * @returns {Uint8ClampedArray}
     */
    encode(data, payloadInput, channel = 'blue', flags = 0) {
        const payload = typeof payloadInput === 'string'
            ? new TextEncoder().encode(payloadInput)
            : (payloadInput instanceof Uint8Array ? payloadInput : new Uint8Array(payloadInput));

        const maxBytes = this.calculateCapacity(data, channel);
        if (payload.length > maxBytes) {
            throw new Error(`Message too large for this image (${payload.length} / ${maxBytes} bytes).`);
        }

        const totalBytes = this.OVERHEAD_BYTES + payload.length;
        const packet = new Uint8Array(totalBytes);
        const view = new DataView(packet.buffer);

        packet.set(this.MAGIC, 0);
        packet[4] = flags & 0xFF;
        view.setUint32(5, payload.length, false);
        packet.set(payload, 9);
        view.setUint32(9 + payload.length, this.crc32(payload), false);

        const channelOffset = channel === 'alpha' ? 3 : 2;
        const requireOpaque = channel !== 'alpha';

        let byteIdx = 0;
        let bitIdx = 0; // 0..7 MSB-first

        for (let i = 0; i + 3 < data.length && byteIdx < totalBytes; i += 4) {
            if (requireOpaque && data[i + 3] !== 255) {
                continue;
            }
            const bit = (packet[byteIdx] >>> (7 - bitIdx)) & 1;
            data[i + channelOffset] = (data[i + channelOffset] & 0xFE) | bit;

            bitIdx++;
            if (bitIdx === 8) {
                bitIdx = 0;
                byteIdx++;
            }
        }

        if (byteIdx !== totalBytes) {
            throw new Error('Insufficient usable pixels to embed payload.');
        }

        return data;
    },

    /**
     * Decode an EVG1 framed payload from pixel data.
     * Verifies magic, length against capacity, and CRC32 before returning.
     * @param {Uint8ClampedArray} data
     * @param {string} channel - 'blue' or 'alpha'
     * @returns {{ payload: Uint8Array, flags: number, encrypted: boolean }}
     */
    decode(data, channel = 'blue') {
        const channelOffset = channel === 'alpha' ? 3 : 2;
        const requireOpaque = channel !== 'alpha';
        const maxPayloadBytes = this.calculateCapacity(data, channel);

        let pixelCursor = 0;

        const readBytes = (count) => {
            const out = new Uint8Array(count);
            let byteIdx = 0;
            let bitIdx = 0;
            let currentByte = 0;

            while (pixelCursor + 3 < data.length && byteIdx < count) {
                const i = pixelCursor;
                pixelCursor += 4;
                if (requireOpaque && data[i + 3] !== 255) {
                    continue;
                }
                currentByte = (currentByte << 1) | (data[i + channelOffset] & 1);
                bitIdx++;
                if (bitIdx === 8) {
                    out[byteIdx++] = currentByte;
                    currentByte = 0;
                    bitIdx = 0;
                }
            }

            if (byteIdx !== count) {
                return null;
            }
            return out;
        };

        const header = readBytes(this.HEADER_BYTES);
        if (!header) {
            const err = new Error('No valid EVG1 header');
            err.code = 'INVALID_FORMAT';
            throw err;
        }

        for (let i = 0; i < 4; i++) {
            if (header[i] !== this.MAGIC[i]) {
                const err = new Error('Invalid EVG1 magic');
                err.code = 'INVALID_FORMAT';
                throw err;
            }
        }

        const flags = header[4];
        const headerView = new DataView(header.buffer);
        const payloadLength = headerView.getUint32(5, false);

        if (payloadLength > maxPayloadBytes) {
            const err = new Error('Payload length exceeds image capacity');
            err.code = 'INVALID_FORMAT';
            throw err;
        }

        const payload = readBytes(payloadLength);
        const crcBytes = readBytes(this.CRC_BYTES);
        if (!payload || !crcBytes) {
            const err = new Error('Truncated EVG1 payload');
            err.code = 'INVALID_FORMAT';
            throw err;
        }

        const storedCrc = new DataView(crcBytes.buffer).getUint32(0, false);
        const computedCrc = this.crc32(payload);
        if (storedCrc !== computedCrc) {
            const err = new Error('CRC32 mismatch');
            err.code = 'INVALID_CRC';
            throw err;
        }

        return {
            payload,
            flags,
            encrypted: (flags & this.FLAG_ENCRYPTED) !== 0
        };
    },

    /**
     * Legacy v1 decoder (null-terminated 8-bit character stream across all pixels)
     * @param {Uint8ClampedArray} data
     * @param {string} channel - 'blue' or 'alpha'
     * @returns {string|null}
     */
    decodeLegacyV1(data, channel = 'blue') {
        const channelOffset = channel === 'alpha' ? 3 : 2;
        const chars = [];
        let currentByte = 0;
        let bitCount = 0;
        let foundTerminator = false;

        for (let i = 0; i + 3 < data.length; i += 4) {
            currentByte = (currentByte << 1) | (data[i + channelOffset] & 1);
            bitCount++;
            if (bitCount === 8) {
                if (currentByte === 0) {
                    foundTerminator = true;
                    break;
                }
                chars.push(String.fromCharCode(currentByte));
                currentByte = 0;
                bitCount = 0;
            }
        }

        if (!foundTerminator || chars.length === 0) {
            return null;
        }
        return chars.join('');
    }
};
