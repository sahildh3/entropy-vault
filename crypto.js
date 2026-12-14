/**
 * Entropy Vault - Cryptography Engine (Refactored)
 * Powered by Web Crypto API
 */

const CryptoEngine = {
    /**
     * Generate SHA-256 hash of a buffer or string
     * @param {ArrayBuffer|string} input 
     * @returns {Promise<ArrayBuffer>}
     */
    async sha256(input) {
        const buffer = typeof input === 'string' ? new TextEncoder().encode(input) : input;
        return await crypto.subtle.digest('SHA-256', buffer);
    },

    /**
     * Calculate a 4-byte checksum for a seed
     * @param {string} seed 
     * @returns {Promise<string>}
     */
    async calculateChecksum(seed) {
        const hash = await this.sha256(seed);
        return this.bufferToHex(hash).slice(0, 8);
    },

    /**
     * Extract entropy from an audio buffer
     * @param {ArrayBuffer} buffer 
     * @returns {Promise<string>}
     */
    async extractAudioEntropy(buffer) {
        const hash = await this.sha256(buffer);
        return this.bufferToHex(hash);
    },

    /**
     * Generate a spec-compliant QR Code using vendored MIT qrcode-generator (qr.js)
     * Byte mode, Error Correction Level M, auto version, 4-module quiet zone, integer pixel scale
     * @param {string} text
     * @param {HTMLCanvasElement} canvas
     * @param {number} minSize
     */
    generateQR(text, canvas, minSize = 240) {
        if (typeof qrcode !== 'function') {
            throw new Error('QR encoder (qr.js) is not available');
        }
        const qr = qrcode(0, 'M');
        qr.addData(String(text), 'Byte');
        qr.make();

        const moduleCount = qr.getModuleCount();
        const quietZone = 4;
        const totalModules = moduleCount + quietZone * 2;
        const scale = Math.max(4, Math.ceil(minSize / totalModules));
        const size = totalModules * scale;

        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = false;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, size, size);
        ctx.fillStyle = '#000000';

        for (let row = 0; row < moduleCount; row++) {
            for (let col = 0; col < moduleCount; col++) {
                if (qr.isDark(row, col)) {
                    ctx.fillRect(
                        (col + quietZone) * scale,
                        (row + quietZone) * scale,
                        scale,
                        scale
                    );
                }
            }
        }
    },

    /**
     * Derive a context-specific seed from the master seed
     * @param {string} masterSeed 
     * @param {string} context 
     * @returns {Promise<string>}
     */
    async deriveContextSeed(masterSeed, context) {
        const combined = masterSeed + context;
        const hash = await this.sha256(combined);
        return this.bufferToHex(hash);
    },

    /**
     * Convert ArrayBuffer to Hex string
     * @param {ArrayBuffer} buffer 
     * @returns {string}
     */
    bufferToHex(buffer) {
        return Array.from(new Uint8Array(buffer))
            .map(b => b.toString(16).padStart(2, '0'))
            .join('');
    },

    /**
     * Normalize a hex seed or split part (trim, strip whitespace/newlines, lowercase)
     * @param {string} input
     * @returns {string}
     */
    normalizeSeed(input) {
        return String(input ?? '').replace(/\s+/g, '').toLowerCase();
    },

    /**
     * Convert Hex string to Uint8Array
     * @param {string} hex 
     * @returns {Uint8Array}
     */
    hexToBytes(hex) {
        if (typeof hex !== 'string') {
            throw new Error('Hex input must be a string');
        }
        if (hex.length === 0) {
            return new Uint8Array(0);
        }
        if (hex.length % 2 !== 0) {
            throw new Error('Invalid hex string: odd length');
        }
        if (!/^[0-9a-fA-F]+$/.test(hex)) {
            throw new Error('Invalid hex string: contains non-hex characters');
        }
        const bytes = new Uint8Array(hex.length / 2);
        for (let i = 0; i < hex.length; i += 2) {
            bytes[i / 2] = parseInt(hex.slice(i, i + 2), 16);
        }
        return bytes;
    },

    /**
     * Derive a CryptoKey using PBKDF2
     * @param {string} seed 
     * @param {string} saltContext 
     * @returns {Promise<CryptoKey>}
     */
    async deriveKey(seed, saltContext) {
        const enc = new TextEncoder();
        const baseKey = await crypto.subtle.importKey(
            'raw',
            enc.encode(seed),
            'PBKDF2',
            false,
            ['deriveKey']
        );

        return await crypto.subtle.deriveKey(
            {
                name: 'PBKDF2',
                salt: enc.encode(saltContext),
                iterations: 200000, // Increased for security
                hash: 'SHA-256'
            },
            baseKey,
            { name: 'AES-GCM', length: 256 },
            false,
            ['encrypt', 'decrypt']
        );
    },

    /**
     * AES-GCM Encryption
     */
    async encrypt(data, key) {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const ciphertext = await crypto.subtle.encrypt(
            { name: 'AES-GCM', iv: iv },
            key,
            data
        );

        const combined = new Uint8Array(iv.length + ciphertext.byteLength);
        combined.set(iv);
        combined.set(new Uint8Array(ciphertext), iv.length);
        return combined;
    },

    /**
     * AES-GCM Decryption
     */
    async decrypt(combinedData, key) {
        const iv = combinedData.slice(0, 12);
        const ciphertext = combinedData.slice(12);
        return await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: iv },
            key,
            ciphertext
        );
    },

    /**
     * Deterministic Password Generation (Legacy v1 — kept untouched for backward compatibility)
     */
    async generatePassword(seed, service, username = '', length = 20) {
        const context = `password:${service}:${username}`;
        const hash = await this.sha256(seed + context);
        const bytes = new Uint8Array(hash);
        
        const charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()-_=+';
        let password = '';
        
        // Use bytes to pick characters deterministically
        for (let i = 0; i < length; i++) {
            // Legacy v1 single-byte modulo over 76-character charset
            const index = bytes[i % bytes.length] % charset.length;
            password += charset[index];
        }
        return password;
    },

    /**
     * Deterministic Password Generation v2
     * Uses HMAC-SHA256 keyed with seed over info + block index, rejection sampling,
     * and deterministic guarantees for required character classes.
     * @param {string} seed
     * @param {string} service
     * @param {string} username
     * @param {number} length (12-64)
     * @param {number} counter (>=1)
     * @param {boolean} allowSymbols
     * @returns {Promise<string>}
     */
    async generatePasswordV2(seed, service, username = '', length = 20, counter = 1, allowSymbols = true) {
        const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
        const LOWER = 'abcdefghijklmnopqrstuvwxyz';
        const DIGITS = '0123456789';
        const SYMBOLS = '!@#$%^&*()-_=+';
        const charset = allowSymbols ? (UPPER + LOWER + DIGITS + SYMBOLS) : (UPPER + LOWER + DIGITS); // 76 or 62 chars
        const requiredClasses = allowSymbols ? [LOWER, UPPER, DIGITS, SYMBOLS] : [LOWER, UPPER, DIGITS];

        const normService = String(service ?? '').trim().toLowerCase().normalize('NFC');
        const normUsername = String(username ?? '').trim().normalize('NFC');
        const normCounter = Math.max(1, parseInt(counter, 10) || 1);
        const targetLen = Math.max(requiredClasses.length, Math.min(64, parseInt(length, 10) || 20));

        const info = JSON.stringify(['evault-pw-v2', normService, normUsername, normCounter]);
        const enc = new TextEncoder();
        const hmacKey = await crypto.subtle.importKey(
            'raw',
            enc.encode(String(seed)),
            { name: 'HMAC', hash: 'SHA-256' },
            false,
            ['sign']
        );

        let blockIndex = 0;
        let block = new Uint8Array(0);
        let offset = 0;

        const nextByte = async () => {
            if (offset >= block.length) {
                const sig = await crypto.subtle.sign('HMAC', hmacKey, enc.encode(info + String(blockIndex)));
                block = new Uint8Array(sig);
                blockIndex++;
                offset = 0;
            }
            return block[offset++];
        };

        const nextInt = async (limit) => {
            const maxValid = Math.floor(256 / limit) * limit;
            while (true) {
                const b = await nextByte();
                if (b < maxValid) {
                    return b % limit;
                }
            }
        };

        const chars = new Array(targetLen);
        for (let i = 0; i < targetLen; i++) {
            chars[i] = charset[await nextInt(charset.length)];
        }

        // Guarantee at least one character from each required class using positions & chars from the same stream
        const availablePositions = Array.from({ length: targetLen }, (_, idx) => idx);
        for (const cls of requiredClasses) {
            const pickIdx = await nextInt(availablePositions.length);
            const pos = availablePositions.splice(pickIdx, 1)[0];
            chars[pos] = cls[await nextInt(cls.length)];
        }

        return chars.join('');
    },

    /**
     * Deterministic Passphrase Generation
     */
    async generatePassphrase(seed, wordlist, count = 4) {
        const hash = await this.sha256(seed + 'passphrase:v1');
        const bytes = new Uint8Array(hash);
        const phrase = [];
        
        for (let i = 0; i < count; i++) {
            // Use 2 bytes for index to support larger wordlists (up to 65536)
            // This ensures we can reach all ~2048 words in the list
            const index = ((bytes[i * 2] << 8) | bytes[i * 2 + 1]) % wordlist.length;
            phrase.push(wordlist[index]);
        }
        return phrase.join('-');
    },

    /**
     * Seed Splitting (XOR based) with evs1 checksummed format:
     * evs1-<64hex>-<8hex part checksum>-<8hex seed checksum>
     */
    async splitSeed(seedHex) {
        const normalized = this.normalizeSeed(seedHex);
        if (!/^[0-9a-f]{64}$/.test(normalized)) {
            throw new Error('Invalid seed format: expected 64-char hex');
        }
        const bytes = this.hexToBytes(normalized);
        const part1 = crypto.getRandomValues(new Uint8Array(bytes.length));
        const part2 = new Uint8Array(bytes.length);
        for (let i = 0; i < bytes.length; i++) {
            part2[i] = bytes[i] ^ part1[i];
        }
        const part1Hex = this.bufferToHex(part1);
        const part2Hex = this.bufferToHex(part2);
        const part1Checksum = await this.calculateChecksum(part1Hex);
        const part2Checksum = await this.calculateChecksum(part2Hex);
        const seedChecksum = await this.calculateChecksum(normalized);
        return {
            part1: `evs1-${part1Hex}-${part1Checksum}-${seedChecksum}`,
            part2: `evs1-${part2Hex}-${part2Checksum}-${seedChecksum}`
        };
    },

    async parseSplitPart(rawPart, label) {
        const normalized = this.normalizeSeed(rawPart);
        if (!normalized) {
            throw new Error(`${label} is required`);
        }

        if (normalized.startsWith('evs1-')) {
            const match = /^evs1-([0-9a-f]{64})-([0-9a-f]{8})-([0-9a-f]{8})$/.exec(normalized);
            if (!match) {
                throw new Error(`${label} has an invalid evs1 format`);
            }
            const [, partHex, partChecksum, seedChecksum] = match;
            const computedPartChecksum = await this.calculateChecksum(partHex);
            if (computedPartChecksum !== partChecksum) {
                throw new Error(`${label} checksum mismatch: part appears corrupted or mistyped`);
            }
            return {
                hex: partHex,
                seedChecksum,
                isLegacy: false
            };
        }

        if (/^[0-9a-f]{64}$/.test(normalized)) {
            return {
                hex: normalized,
                seedChecksum: null,
                isLegacy: true
            };
        }

        throw new Error(`${label} must be an evs1 split part or a 64-char hex string`);
    },

    async reconstructSeed(part1Input, part2Input) {
        const parsed1 = await this.parseSplitPart(part1Input, 'Part 1');
        const parsed2 = await this.parseSplitPart(part2Input, 'Part 2');

        if (!parsed1.isLegacy && !parsed2.isLegacy && parsed1.seedChecksum !== parsed2.seedChecksum) {
            throw new Error('Seed checksum mismatch: Part 1 and Part 2 do not belong to the same seed');
        }

        const p1 = this.hexToBytes(parsed1.hex);
        const p2 = this.hexToBytes(parsed2.hex);
        if (p1.length !== p2.length) throw new Error('Parts length mismatch');

        const seedBytes = new Uint8Array(p1.length);
        for (let i = 0; i < p1.length; i++) {
            seedBytes[i] = p1[i] ^ p2[i];
        }
        const seedHex = this.bufferToHex(seedBytes);
        const computedSeedChecksum = await this.calculateChecksum(seedHex);

        if (!parsed1.isLegacy && computedSeedChecksum !== parsed1.seedChecksum) {
            throw new Error('Reconstructed seed checksum mismatch: parts do not match the original seed');
        }
        if (!parsed2.isLegacy && computedSeedChecksum !== parsed2.seedChecksum) {
            throw new Error('Reconstructed seed checksum mismatch: parts do not match the original seed');
        }

        return {
            seed: seedHex,
            isLegacy: parsed1.isLegacy || parsed2.isLegacy
        };
    },

    /**
     * EVB2 Passphrase-Encrypted Backup Format:
     * "EVB2" (4 bytes) + version (1 byte) + salt (16 bytes) + iv (12 bytes) + AES-GCM ciphertext
     */
    BACKUP_V2_MAGIC: new Uint8Array([0x45, 0x56, 0x42, 0x32]), // "EVB2"
    BACKUP_V2_VERSION: 1,
    BACKUP_V2_ITERATIONS: 600000,

    isBackupV2(bytes) {
        return bytes instanceof Uint8Array &&
            bytes.length >= 4 &&
            bytes[0] === 0x45 &&
            bytes[1] === 0x56 &&
            bytes[2] === 0x42 &&
            bytes[3] === 0x32;
    },

    async deriveBackupKey(passphrase, salt) {
        const enc = new TextEncoder();
        const baseKey = await crypto.subtle.importKey(
            'raw',
            enc.encode(passphrase),
            'PBKDF2',
            false,
            ['deriveKey']
        );

        return await crypto.subtle.deriveKey(
            {
                name: 'PBKDF2',
                salt: salt,
                iterations: this.BACKUP_V2_ITERATIONS,
                hash: 'SHA-256'
            },
            baseKey,
            { name: 'AES-GCM', length: 256 },
            false,
            ['encrypt', 'decrypt']
        );
    },

    async encryptBackupV2(plaintextBytes, passphrase) {
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const key = await this.deriveBackupKey(passphrase, salt);
        const ciphertext = new Uint8Array(
            await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintextBytes)
        );

        const headerLen = 4 + 1 + 16 + 12; // 33 bytes
        const output = new Uint8Array(headerLen + ciphertext.length);
        output.set(this.BACKUP_V2_MAGIC, 0);
        output[4] = this.BACKUP_V2_VERSION;
        output.set(salt, 5);
        output.set(iv, 21);
        output.set(ciphertext, 33);
        return output;
    },

    async decryptBackupV2(bytes, passphrase) {
        if (!this.isBackupV2(bytes) || bytes.length < 49) {
            throw new Error('Invalid EVB2 backup file');
        }
        const version = bytes[4];
        if (version !== this.BACKUP_V2_VERSION) {
            throw new Error(`Unsupported backup version: ${version}`);
        }
        const salt = bytes.slice(5, 21);
        const iv = bytes.slice(21, 33);
        const ciphertext = bytes.slice(33);
        const key = await this.deriveBackupKey(passphrase, salt);
        return await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
    },

    /**
     * EVF2 File Locker Format:
     * "EVF2" (4 bytes) + version (1 byte) + contextTag (4 bytes = first 4 bytes of SHA-256('ctx:' + context))
     * + iv (12 bytes) + AES-GCM ciphertext of [2-byte BE name length | UTF-8 filename | file bytes]
     */
    FILE_V2_MAGIC: new Uint8Array([0x45, 0x56, 0x46, 0x32]), // "EVF2"
    FILE_V2_VERSION: 1,

    isFileV2(bytes) {
        return bytes instanceof Uint8Array &&
            bytes.length >= 4 &&
            bytes[0] === 0x45 &&
            bytes[1] === 0x56 &&
            bytes[2] === 0x46 &&
            bytes[3] === 0x32;
    },

    async computeContextTag(context) {
        const hash = await this.sha256('ctx:' + String(context ?? ''));
        return new Uint8Array(hash).slice(0, 4);
    },

    tagsEqual(a, b) {
        if (!a || !b || a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) {
            if (a[i] !== b[i]) return false;
        }
        return true;
    },

    async encryptFileV2(fileBytes, filename, key, context) {
        const rawBytes = fileBytes instanceof Uint8Array ? fileBytes : new Uint8Array(fileBytes);
        const enc = new TextEncoder();
        let nameBytes = enc.encode(String(filename || 'file'));
        if (nameBytes.length > 65535) {
            nameBytes = nameBytes.slice(0, 65535);
        }

        const plaintext = new Uint8Array(2 + nameBytes.length + rawBytes.length);
        new DataView(plaintext.buffer).setUint16(0, nameBytes.length, false);
        plaintext.set(nameBytes, 2);
        plaintext.set(rawBytes, 2 + nameBytes.length);

        const contextTag = await this.computeContextTag(context);
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const ciphertext = new Uint8Array(
            await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext)
        );

        const headerLen = 4 + 1 + 4 + 12; // 21 bytes
        const output = new Uint8Array(headerLen + ciphertext.length);
        output.set(this.FILE_V2_MAGIC, 0);
        output[4] = this.FILE_V2_VERSION;
        output.set(contextTag, 5);
        output.set(iv, 9);
        output.set(ciphertext, 21);
        return output;
    },

    parseFileV2Header(bytes) {
        if (!this.isFileV2(bytes) || bytes.length < 39) {
            throw new Error('Invalid EVF2 file');
        }
        const version = bytes[4];
        if (version !== this.FILE_V2_VERSION) {
            throw new Error(`Unsupported file format version: ${version}`);
        }
        return {
            version,
            contextTag: bytes.slice(5, 9),
            iv: bytes.slice(9, 21),
            ciphertext: bytes.slice(21)
        };
    },

    async decryptFileV2(bytes, key) {
        const header = this.parseFileV2Header(bytes);
        const decrypted = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: header.iv },
            key,
            header.ciphertext
        );
        const plain = new Uint8Array(decrypted);
        if (plain.length < 2) {
            throw new Error('Corrupted EVF2 payload');
        }
        const nameLen = new DataView(plain.buffer, plain.byteOffset, plain.byteLength).getUint16(0, false);
        if (2 + nameLen > plain.length) {
            throw new Error('Invalid filename length in EVF2 payload');
        }
        const decodedName = new TextDecoder('utf-8', { fatal: true }).decode(plain.slice(2, 2 + nameLen));
        const safeName = decodedName.replace(/[\\/]/g, '_').replace(/\0/g, '').trim() || 'decrypted_file';
        const data = plain.slice(2 + nameLen);
        return { filename: safeName, data };
    },

    /**
     * Deterministic Random Number Generator
     */
    createDRNG(seed) {
        let h = 0;
        for (let i = 0; i < seed.length; i++) {
            h = Math.imul(31, h) + seed.charCodeAt(i) | 0;
        }
        return function() {
            h = Math.imul(h ^ h >>> 16, 0x85ebca6b);
            h = Math.imul(h ^ h >>> 13, 0xc2b2ae35);
            return ((h ^= h >>> 16) >>> 0) / 0x100000000;
        };
    }
};
