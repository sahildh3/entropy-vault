/**
 * Entropy Vault - Main Application Logic (Refined)
 * 100% Vanilla JavaScript | Privacy-First | Deterministic
 */

const APP_VERSION = '3.0.0';

const App = {
    state: {
        images: [],
        audioEntropy: '',
        masterSeed: '',
        activeView: 'entry',
        activeTab: 'identity',
        stegoMode: 'encode',
        stegoCover: null,
        stegoBitmap: null,
        stegoOutputUrl: null,
        stegoDecodeUrl: null,
        encryptFiles: [],
        decryptFile: null,
        exportData: null,
        wordlist: [],
        wordlistLoaded: false,
        context: 'personal',
        knownContexts: new Set(['personal', 'work', 'ghost', 'custom']),
        encryptResults: [],
        encryptBatchId: 0,
        sessionTimeout: 60, // seconds
        timerInterval: null,
        sessionDeadline: null,
        hiddenAt: null,
        isLocked: false,
        targetTab: null,
        isSecureMode: false,
        secureRevealTimer: null,
        secureRevealInterval: null,
        cameraStream: null,
        qrScanActive: false,
        qrScanTimer: null,
        audioStream: null,
        mediaRecorder: null,
        recordingDiscardOnStop: false,
        recordingBtnOriginalMarkup: null,
        objectUrls: new Set(),
        activeDialogCancel: null
    },

    async init() {
        const versionBadge = document.getElementById('app-version-badge');
        if (versionBadge) {
            versionBadge.textContent = `v${APP_VERSION}`;
        }
        this.checkSecureContext();
        this.bindEvents();
        await this.loadWordlist();
        await this.initQRScannerAvailability();
        this.checkPWA();
        this.registerServiceWorker();
        console.log(`Entropy Vault v${APP_VERSION} Initialized`);
    },

    registerServiceWorker() {
        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.register('sw.js').then(() => {
                console.log('SW registered');
            }).catch(err => {
                console.log('SW failed', err);
            });
        }
    },

    checkSecureContext() {
        if (!window.isSecureContext) {
            setTimeout(() => {
                this.notify('Insecure Context Detected: Camera, Microphone, and Clipboard APIs may be restricted. Use HTTPS for full functionality.', 'error');
            }, 1000);
        }
    },

    bindEvents() {
        // Navigation
        document.querySelectorAll('.tab-nav .tab-btn').forEach(btn => {
            btn.onclick = () => this.switchTab(btn.dataset.tab);
        });

        // Entropy Engine
        document.getElementById('image-slots').addEventListener('click', (e) => {
            if (e.target.closest('.slot.empty')) {
                document.getElementById('file-input').click();
            }
        });
        document.getElementById('btn-capture').onclick = () => this.openCamera();
        document.getElementById('file-input').onchange = async (e) => {
            const files = Array.from(e.target.files || []);
            e.target.value = '';
            if (files.length > 0) await this.handleFiles(files);
        };
        document.getElementById('btn-record-audio').onclick = () => this.recordAudio();
        document.getElementById('btn-audio-entropy').onclick = () => document.getElementById('audio-input').click();
        document.getElementById('audio-input').onchange = async (e) => {
            const file = e.target.files && e.target.files[0];
            e.target.value = '';
            if (file) await this.handleAudioEntropy(file);
        };
        document.getElementById('btn-generate').onclick = () => this.initializeVault();
        document.getElementById('btn-reset').onclick = () => location.reload();

        // Entry Screen Restore from Seed
        const entrySeedInput = document.getElementById('entry-import-seed-input');
        const entrySeedMsg = document.getElementById('entry-import-validation-msg');
        entrySeedInput.oninput = (e) => this.validateImportSeed(e.target.value, entrySeedMsg);
        document.getElementById('btn-entry-import-seed-run').onclick = () => this.importSeed(entrySeedInput, entrySeedMsg);
        document.getElementById('btn-entry-scan-qr').onclick = () => this.openQRScanner(entrySeedInput, entrySeedMsg);
        document.getElementById('btn-entry-paste-seed').onclick = async () => {
            try {
                const text = await navigator.clipboard.readText();
                entrySeedInput.value = text.trim();
                this.validateImportSeed(entrySeedInput.value, entrySeedMsg);
            } catch (err) {
                this.notify('Failed to read clipboard. Please paste manually.', 'error');
            }
        };

        // Home Shortcuts
        document.getElementById('btn-home-locker').onclick = () => {
            this.state.targetTab = 'vault';
            document.getElementById('file-input').click();
        };
        document.getElementById('btn-home-stego').onclick = () => {
            this.state.targetTab = 'ghost';
            document.getElementById('file-input').click();
        };

        // Session Lock
        document.getElementById('lock-timeout').oninput = (e) => this.updateSessionTimeout(e.target.value);

        // Close modals on backdrop click
        document.querySelectorAll('.modal, .legal-modal').forEach(modal => {
            modal.onclick = (e) => {
                if (e.target === modal) {
                    if (modal.id === 'camera-modal') {
                        this.closeCamera();
                    } else if (modal.id === 'passphrase-modal' || modal.id === 'confirm-modal') {
                        if (this.state.activeDialogCancel) {
                            this.state.activeDialogCancel();
                        }
                    } else {
                        modal.classList.remove('active');
                    }
                }
            };
        });

        // Context Profile & Secure Mode
        document.getElementById('profile-context').onchange = (e) => {
            const selected = e.target.value;
            if (selected === 'custom') {
                const customInput = document.getElementById('custom-profile-name');
                const normalizedName = this.normalizeCustomProfileName(customInput.value);
                const nextContext = normalizedName ? `custom:${normalizedName}` : 'custom';
                this.syncProfileDropdown(nextContext);
                this.notify(`Switched to ${this.state.context} context`, 'info');
                this.setupDashboard();
                customInput.focus();
            } else {
                this.syncProfileDropdown(selected);
                this.notify(`Switched to ${this.state.context} context`, 'info');
                this.setupDashboard();
            }
        };
        document.getElementById('btn-apply-custom-profile').onclick = () => this.applyCustomProfile();
        document.getElementById('custom-profile-name').onkeydown = (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                this.applyCustomProfile();
            }
        };
        document.getElementById('btn-toggle-secure').onclick = () => this.toggleSecureMode();
        document.getElementById('btn-reveal-secure').onclick = () => this.toggleSecureReveal();

        // Identity Engine
        document.getElementById('pass-length').oninput = (e) => {
            document.getElementById('pass-length-val').textContent = e.target.value;
            this.updatePasswordStrength();
        };
        document.getElementById('pass-algo').onchange = () => this.updatePasswordStrength();
        document.getElementById('pass-symbols').onchange = () => this.updatePasswordStrength();
        document.getElementById('service-name').oninput = () => this.updatePasswordStrength();
        document.getElementById('btn-gen-password').onclick = () => this.generatePassword();
        document.getElementById('btn-regen-passphrase').onclick = () => this.generatePassphrase();
        document.getElementById('passphrase-count').onchange = () => this.generatePassphrase();

        // Vault Engine
        document.getElementById('btn-encrypt-upload').onclick = () => document.getElementById('encrypt-file-input').click();
        document.getElementById('encrypt-file-input').onchange = (e) => {
            const files = Array.from(e.target.files || []);
            e.target.value = '';
            if (files.length > 0) this.handleEncryptFiles(files);
        };
        document.getElementById('btn-encrypt-file-run').onclick = () => this.encryptFilesBatch();
        document.getElementById('btn-encrypt-download-all').onclick = () => this.downloadAllEncryptedFiles();

        document.getElementById('btn-decrypt-upload').onclick = () => document.getElementById('decrypt-file-input').click();
        document.getElementById('decrypt-file-input').onchange = (e) => {
            const file = e.target.files && e.target.files[0];
            e.target.value = '';
            if (file) this.handleDecryptFile(file);
        };
        document.getElementById('btn-decrypt-file-run').onclick = () => this.decryptFile();

        document.getElementById('btn-encrypt-text').onclick = () => this.encryptText();
        document.getElementById('btn-decrypt-text').onclick = () => this.decryptText();
        document.getElementById('btn-save-note').onclick = () => this.saveNote();
        document.getElementById('btn-load-note').onclick = () => this.loadNote();

        // Ghost Layer
        document.querySelectorAll('.stego-mode-toggle .mode-btn').forEach(btn => {
            btn.onclick = () => this.switchStegoMode(btn.dataset.mode);
        });
        document.getElementById('btn-stego-cover-upload').onclick = () => document.getElementById('stego-cover-input').click();
        document.getElementById('stego-cover-input').onchange = async (e) => {
            const file = e.target.files[0];
            e.target.value = '';
            if (file) await this.handleStegoCoverFile(file);
        };
        document.getElementById('btn-stego-upload').onclick = () => document.getElementById('stego-file-input').click();
        document.getElementById('stego-file-input').onchange = async (e) => {
            const file = e.target.files[0];
            e.target.value = '';
            if (file) await this.handleStegoFile(file);
        };
        document.getElementById('stego-channel').onchange = () => {
            this.updateStegoChannelUI();
            this.updateStegoCapacity();
        };
        document.getElementById('stego-encrypt-toggle').onchange = () => this.updateStegoCapacity();
        document.getElementById('stego-message').oninput = () => this.updateStegoCapacity();
        document.getElementById('btn-stego-process').onclick = () => this.processStego();
        document.getElementById('btn-stego-decode').onclick = () => this.decodeStego();

        // Tools
        document.getElementById('btn-export-qr-preview').onclick = () => this.exportQRPreview();
        document.getElementById('btn-export-json-preview').onclick = () => this.exportJSONPreview();
        document.getElementById('btn-download-qr').onclick = () => this.downloadQR();
        document.getElementById('btn-download-json').onclick = () => this.downloadJSON();
        const toolsSeedInput = document.getElementById('import-seed-input');
        const toolsSeedMsg = document.getElementById('import-validation-msg');
        document.getElementById('btn-import-seed-run').onclick = () => this.importSeed(toolsSeedInput, toolsSeedMsg);
        document.getElementById('btn-tools-scan-qr').onclick = () => this.openQRScanner(toolsSeedInput, toolsSeedMsg);
        toolsSeedInput.oninput = (e) => this.validateImportSeed(e.target.value, toolsSeedMsg);
        
        // Paste Seed functionality
        document.getElementById('btn-paste-seed').onclick = async () => {
            try {
                const text = await navigator.clipboard.readText();
                toolsSeedInput.value = text.trim();
                this.validateImportSeed(toolsSeedInput.value, toolsSeedMsg);
            } catch (err) {
                this.notify('Failed to read clipboard. Please paste manually.', 'error');
            }
        };

        document.getElementById('btn-split-seed').onclick = () => this.splitSeed();
        document.getElementById('btn-reconstruct-ui').onclick = () => {
            document.getElementById('reconstruct-zone').classList.toggle('hidden');
            document.getElementById('split-result').classList.add('hidden');
        };
        document.getElementById('btn-reconstruct-run').onclick = () => this.reconstructSeed();
        document.getElementById('btn-export-backup').onclick = () => this.exportBackup();
        document.getElementById('btn-import-backup-ui').onclick = () => document.getElementById('backup-input').click();
        document.getElementById('backup-input').onchange = async (e) => {
            const file = e.target.files[0];
            e.target.value = '';
            if (file) await this.importBackup(file);
        };

        // Utils
        document.getElementById('btn-copy-seed').onclick = (e) => this.copyToClipboard(this.state.masterSeed, e.target);
        document.querySelectorAll('.btn-copy-inline').forEach(btn => {
            btn.onclick = (e) => {
                const resultBox = btn.closest('.result-box') || btn.closest('.card') || btn.closest('.split-part');
                const code = resultBox.querySelector('code') || resultBox.querySelector('#passphrase-result');
                this.copyToClipboard(code.textContent, e.target);
            };
        });

        // Privacy Banner Logic
        if (!localStorage.getItem('privacy_accepted')) {
            document.getElementById('privacy-banner').classList.remove('hidden');
        }
        document.getElementById('btn-accept-privacy').onclick = () => {
            localStorage.setItem('privacy_accepted', 'true');
            document.getElementById('privacy-banner').classList.add('hidden');
        };

        // Legal Modals
        document.getElementById('link-privacy').onclick = (e) => {
            e.preventDefault();
            document.getElementById('privacy-modal').classList.add('active');
        };
        document.getElementById('link-terms').onclick = (e) => {
            e.preventDefault();
            document.getElementById('terms-modal').classList.add('active');
        };
        document.querySelectorAll('.btn-close-modal').forEach(btn => {
            btn.onclick = (e) => {
                const modal = e.target.closest('.legal-modal') || e.target.closest('.modal');
                if (modal) modal.classList.remove('active');
            };
        });

        // Activity listeners for session timer reset (only while dashboard is active)
        const onActivity = () => {
            if (this.isDashboardActive()) {
                this.resetSessionTimer();
            }
        };
        window.addEventListener('pointerdown', onActivity, { passive: true });
        window.addEventListener('keydown', onActivity);
        document.addEventListener('input', onActivity, { capture: true, passive: true });
        window.addEventListener('touchstart', onActivity, { passive: true });
        document.addEventListener('scroll', onActivity, { capture: true, passive: true });
        document.addEventListener('visibilitychange', () => this.handleVisibilityChange());
    },

    // --- Notifications ---
    notify(message, type = 'info') {
        const container = document.getElementById('notification-container');
        const toast = document.createElement('div');
        const safeType = ['info', 'success', 'error', 'warning'].includes(type) ? type : 'info';
        toast.className = `notification ${safeType}`;
        toast.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>';
        const textSpan = document.createElement('span');
        textSpan.textContent = String(message ?? '');
        toast.appendChild(textSpan);
        container.appendChild(toast);
        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateY(-20px)';
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    },

    // --- Object URL Tracking ---
    trackObjectUrl(url) {
        this.state.objectUrls.add(url);
        return url;
    },

    revokeObjectUrl(url) {
        if (!url) return;
        try {
            URL.revokeObjectURL(url);
        } catch (e) {
            // Ignore revoke errors
        }
        this.state.objectUrls.delete(url);
    },

    revokeAllObjectUrls() {
        this.state.objectUrls.forEach(url => {
            try {
                URL.revokeObjectURL(url);
            } catch (e) {
                // Ignore revoke errors
            }
        });
        this.state.objectUrls.clear();
        this.state.stegoOutputUrl = null;
        this.state.stegoDecodeUrl = null;
    },

    // --- Session Management ---
    isDashboardActive() {
        return this.state.activeView === 'dashboard' && !this.state.isLocked && Boolean(this.state.masterSeed);
    },

    updateSessionTimeout(val) {
        const seconds = parseInt(val, 10);
        this.state.sessionTimeout = Number.isFinite(seconds) ? seconds : 60;
        document.getElementById('lock-timeout-val').textContent = this.state.sessionTimeout === 0 ? 'Disabled' : this.state.sessionTimeout;
        if (this.isDashboardActive()) {
            this.resetSessionTimer();
        }
        if (this.state.sessionTimeout === 0) {
            this.notify('Session timeout disabled', 'info');
        } else {
            this.notify(`Session timeout set to ${this.state.sessionTimeout}s`, 'info');
        }
    },

    stopSessionTimer() {
        if (this.state.timerInterval) {
            clearInterval(this.state.timerInterval);
            this.state.timerInterval = null;
        }
        this.state.sessionDeadline = null;
        this.state.hiddenAt = null;
    },

    startSessionTimer() {
        this.state.isLocked = false;
        this.state.hiddenAt = null;
        if (!this.isDashboardActive()) {
            this.stopSessionTimer();
            return;
        }
        this.resetSessionTimer();
    },

    resetSessionTimer() {
        if (!this.isDashboardActive()) {
            this.stopSessionTimer();
            return;
        }
        if (this.state.timerInterval) {
            clearInterval(this.state.timerInterval);
            this.state.timerInterval = null;
        }
        if (this.state.sessionTimeout === 0) {
            this.state.sessionDeadline = null;
            this.updateTimerUI('∞');
            return;
        }
        this.state.sessionDeadline = Date.now() + this.state.sessionTimeout * 1000;
        this.updateTimerUI(this.state.sessionTimeout);

        this.state.timerInterval = setInterval(() => {
            if (!this.isDashboardActive()) {
                this.stopSessionTimer();
                return;
            }
            const timeLeft = Math.max(0, Math.ceil((this.state.sessionDeadline - Date.now()) / 1000));
            this.updateTimerUI(timeLeft);
            if (timeLeft <= 0) {
                this.lockSession();
            }
        }, 1000);
    },

    handleVisibilityChange() {
        if (!this.isDashboardActive() || this.state.sessionTimeout === 0) {
            this.state.hiddenAt = null;
            return;
        }
        if (document.hidden) {
            this.state.hiddenAt = Date.now();
        } else {
            const now = Date.now();
            const hiddenDuration = this.state.hiddenAt ? now - this.state.hiddenAt : 0;
            const timeoutMs = this.state.sessionTimeout * 1000;
            this.state.hiddenAt = null;

            if (hiddenDuration >= timeoutMs || (this.state.sessionDeadline && now >= this.state.sessionDeadline)) {
                this.lockSession();
            } else if (this.state.sessionDeadline) {
                const timeLeft = Math.max(0, Math.ceil((this.state.sessionDeadline - now) / 1000));
                this.updateTimerUI(timeLeft);
            }
        }
    },

    updateTimerUI(seconds) {
        const timerEl = document.getElementById('session-timer');
        if (typeof seconds === 'string' || !Number.isFinite(seconds)) {
            timerEl.textContent = String(seconds);
            return;
        }
        const clamped = Math.max(0, Math.floor(seconds));
        const min = Math.floor(clamped / 60).toString().padStart(2, '0');
        const sec = (clamped % 60).toString().padStart(2, '0');
        timerEl.textContent = `${min}:${sec}`;
    },

    lockSession() {
        this.state.isLocked = true;
        this.stopSessionTimer();
        this.clearSecureReveal();
        this.clearEncryptResults();

        // Cancel any active in-page dialogs and close modals
        if (this.state.activeDialogCancel) {
            this.state.activeDialogCancel();
        }
        document.querySelectorAll('.legal-modal').forEach(m => m.classList.remove('active'));

        // Stop camera and microphone
        this.closeCamera();
        this.stopAudioRecording(true);

        // Release ImageBitmaps
        this.state.images.forEach(img => {
            if (img && img.bitmap && typeof img.bitmap.close === 'function') {
                try { img.bitmap.close(); } catch (e) { /* ignore */ }
            }
        });
        if (this.state.stegoCover && this.state.stegoCover.bitmap && typeof this.state.stegoCover.bitmap.close === 'function') {
            try { this.state.stegoCover.bitmap.close(); } catch (e) { /* ignore */ }
        }
        if (this.state.stegoBitmap && typeof this.state.stegoBitmap.close === 'function') {
            try { this.state.stegoBitmap.close(); } catch (e) { /* ignore */ }
        }

        // Wipe sensitive in-memory state
        this.state.masterSeed = '';
        this.state.exportData = null;
        this.state.images = [];
        this.state.audioEntropy = '';
        this.state.stegoCover = null;
        this.state.stegoBitmap = null;
        this.state.encryptFiles = [];
        this.state.decryptFile = null;
        this.state.targetTab = null;
        this.state.knownContexts = new Set(['personal', 'work', 'ghost', 'custom']);

        // Revoke all tracked object URLs
        this.revokeAllObjectUrls();

        // Clear all sensitive DOM outputs and inputs
        document.getElementById('derived-password').textContent = '********';
        document.getElementById('password-result').classList.add('hidden');
        document.getElementById('service-name').value = '';
        document.getElementById('username-context').value = '';
        document.getElementById('pass-algo').value = 'v2';
        document.getElementById('pass-counter').value = '1';
        document.getElementById('pass-symbols').checked = true;
        document.getElementById('pass-length').value = '20';
        document.getElementById('pass-length-val').textContent = '20';
        this.updatePasswordStrength();

        if (this.state.wordlistLoaded) {
            document.getElementById('passphrase-result').textContent = '---- ---- ---- ----';
            document.getElementById('passphrase-entropy-bits').textContent = '';
        }

        document.getElementById('display-seed').textContent = '0000...0000';
        document.getElementById('seed-checksum').textContent = '00000000';
        this.syncProfileDropdown('personal');

        document.getElementById('seed-fingerprint').textContent = '';

        document.getElementById('shadow-username').textContent = 'Shadow_User';
        document.getElementById('shadow-id').textContent = 'ID: 000000';
        const avatarCanvas = document.getElementById('avatar-canvas');
        if (avatarCanvas) {
            const avatarCtx = avatarCanvas.getContext('2d');
            if (avatarCtx) avatarCtx.clearRect(0, 0, avatarCanvas.width, avatarCanvas.height);
        }

        document.getElementById('seed-part-1').textContent = '';
        document.getElementById('seed-part-2').textContent = '';
        document.getElementById('split-result').classList.add('hidden');

        document.getElementById('reconstruct-part-1').value = '';
        document.getElementById('reconstruct-part-2').value = '';
        document.getElementById('reconstruct-zone').classList.add('hidden');

        document.getElementById('text-locker-input').value = '';
        document.getElementById('text-locker-output').textContent = '';
        document.getElementById('text-locker-result').classList.add('hidden');
        document.getElementById('text-locker-error').classList.add('hidden');

        document.getElementById('vault-notes').value = '';

        document.getElementById('json-preview-text').textContent = '';
        document.getElementById('json-preview-container').classList.add('hidden');

        const qrCanvas = document.getElementById('qr-canvas');
        if (qrCanvas) {
            const qrCtx = qrCanvas.getContext('2d');
            if (qrCtx) qrCtx.clearRect(0, 0, qrCanvas.width, qrCanvas.height);
            qrCanvas.width = 0;
            qrCanvas.height = 0;
        }
        document.getElementById('qr-container').classList.add('hidden');
        document.getElementById('export-preview-zone').classList.add('hidden');

        const stegoInputPreview = document.getElementById('stego-input-preview');
        const stegoOutputImg = document.getElementById('stego-output-img');
        const stegoDownloadLink = document.getElementById('btn-download-stego');
        stegoInputPreview.removeAttribute('src');
        stegoOutputImg.removeAttribute('src');
        stegoDownloadLink.removeAttribute('href');
        document.getElementById('stego-result').classList.add('hidden');
        document.getElementById('stego-message').value = '';
        const usedBytesEl = document.getElementById('stego-used-bytes');
        usedBytesEl.textContent = '0';
        usedBytesEl.classList.remove('capacity-over');
        document.getElementById('stego-capacity').textContent = '0';
        document.getElementById('stego-cover-input').value = '';
        document.getElementById('stego-cover-name').textContent = 'No cover image selected';
        document.getElementById('stego-file-input').value = '';
        document.getElementById('stego-decode-name').textContent = 'No stego PNG selected';
        document.getElementById('stego-encrypt-toggle').checked = true;
        document.getElementById('stego-legacy-v1').checked = false;
        document.getElementById('stego-channel').value = 'blue';
        document.getElementById('stego-alpha-hint').classList.add('hidden');

        document.getElementById('encrypt-file-list').textContent = '';
        document.getElementById('encrypt-file-info').classList.add('hidden');
        document.getElementById('encrypt-file-input').value = '';

        document.getElementById('decrypt-file-name').textContent = '';
        document.getElementById('decrypt-file-info').classList.add('hidden');
        document.getElementById('decrypt-success').classList.add('hidden');
        document.getElementById('decrypt-error').classList.add('hidden');
        document.getElementById('decrypt-error-text').textContent = 'Decryption Failed';
        document.getElementById('decrypt-file-input').value = '';
        document.getElementById('backup-input').value = '';

        document.getElementById('import-seed-input').value = '';
        const toolsValidationMsg = document.getElementById('import-validation-msg');
        toolsValidationMsg.textContent = '';
        toolsValidationMsg.className = 'validation-msg hidden';

        document.getElementById('entry-import-seed-input').value = '';
        const entryValidationMsg = document.getElementById('entry-import-validation-msg');
        entryValidationMsg.textContent = '';
        entryValidationMsg.className = 'validation-msg hidden';

        document.getElementById('entry-secret-passphrase').value = '';
        document.getElementById('backup-passphrase-1').value = '';
        document.getElementById('backup-passphrase-2').value = '';

        // Reset entry screen entropy inputs/stats
        document.getElementById('file-input').value = '';
        document.getElementById('audio-input').value = '';
        const audioBtn = document.getElementById('btn-audio-entropy');
        audioBtn.classList.remove('btn-primary');
        audioBtn.classList.add('btn-outline');
        this.updateImageSlots();
        this.updateEntropyStats();

        this.showView('entry');
        this.notify('Vault locked. Re-enter your entropy or import your seed.', 'info');
    },

    clearSecureReveal() {
        if (this.state.secureRevealTimer) {
            clearTimeout(this.state.secureRevealTimer);
            this.state.secureRevealTimer = null;
        }
        if (this.state.secureRevealInterval) {
            clearInterval(this.state.secureRevealInterval);
            this.state.secureRevealInterval = null;
        }
        document.body.classList.remove('secure-revealed');
        const revealBtn = document.getElementById('btn-reveal-secure');
        if (revealBtn) {
            revealBtn.textContent = 'Reveal for 5 s';
        }
    },

    toggleSecureReveal() {
        if (!this.state.isSecureMode) return;
        if (document.body.classList.contains('secure-revealed')) {
            this.clearSecureReveal();
            return;
        }
        this.clearSecureReveal();
        document.body.classList.add('secure-revealed');
        let remaining = 5;
        const revealBtn = document.getElementById('btn-reveal-secure');
        if (revealBtn) {
            revealBtn.textContent = `Hide (${remaining} s)`;
        }
        this.state.secureRevealInterval = setInterval(() => {
            remaining -= 1;
            if (remaining > 0 && revealBtn) {
                revealBtn.textContent = `Hide (${remaining} s)`;
            }
        }, 1000);
        this.state.secureRevealTimer = setTimeout(() => {
            this.clearSecureReveal();
        }, 5000);
    },

    toggleSecureMode() {
        this.state.isSecureMode = !this.state.isSecureMode;
        if (!this.state.isSecureMode) {
            this.clearSecureReveal();
        }
        document.body.classList.toggle('secure-mode', this.state.isSecureMode);
        document.getElementById('secure-icon-off').classList.toggle('hidden', this.state.isSecureMode);
        document.getElementById('secure-icon-on').classList.toggle('hidden', !this.state.isSecureMode);
        document.getElementById('secure-mode-badge').classList.toggle('hidden', !this.state.isSecureMode);
        document.getElementById('btn-reveal-secure').classList.toggle('hidden', !this.state.isSecureMode);
        this.notify(`Secure Mode ${this.state.isSecureMode ? 'Enabled' : 'Disabled'}`, 'info');
    },

    // --- Entropy Engine ---
    async handleFiles(files) {
        const fileList = Array.from(files || []);
        let addedCount = 0;
        for (let i = 0; i < fileList.length; i++) {
            const file = fileList[i];
            try {
                const bitmap = await this.getBitmap(file);
                if (i === 0 && this.state.targetTab === 'ghost' && !this.state.stegoCover) {
                    await this.setStegoCover(file, { silent: true });
                }
                const hash = await this.extractEntropy(bitmap);
                if (this.state.images.some(img => img.hash === hash)) {
                    if (bitmap && typeof bitmap.close === 'function') {
                        try { bitmap.close(); } catch (e) { /* ignore */ }
                    }
                    this.notify('Duplicate image ignored: ' + file.name, 'warning');
                    continue;
                }
                this.state.images.push({ bitmap, hash });
                addedCount++;
                this.updateImageSlots();
                this.updateEntropyStats();
                this.updateStegoCapacity();
            } catch (e) {
                console.error('Failed to process image:', e);
                this.notify('Failed to process image: ' + file.name, 'error');
            }
        }
        if (addedCount > 0) {
            this.notify(`${addedCount} image(s) processed`, 'success');
        }
    },

    /**
     * Cross-browser compatible way to get an image bitmap or element
     */
    async getBitmap(file) {
        if (window.createImageBitmap) {
            try {
                return await createImageBitmap(file);
            } catch (e) {
                console.warn('createImageBitmap failed, falling back to Image object', e);
            }
        }
        
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => {
                const img = new Image();
                img.onload = () => resolve(img);
                img.onerror = () => reject(new Error('Failed to load image'));
                img.src = e.target.result;
            };
            reader.onerror = () => reject(new Error('Failed to read file'));
            reader.readAsDataURL(file);
        });
    },

    async handleAudioEntropy(file) {
        if (!file) return;
        const buffer = await file.arrayBuffer();
        this.state.audioEntropy = await CryptoEngine.extractAudioEntropy(buffer);
        this.updateEntropyStats();
        this.notify('Audio entropy added to pool', 'success');
        document.getElementById('btn-audio-entropy').classList.add('btn-primary');
        document.getElementById('btn-audio-entropy').classList.remove('btn-outline');
    },

    async recordAudio() {
        if (typeof MediaRecorder === 'undefined') {
            return this.notify('Media Recording is not supported in this browser.', 'error');
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const mediaRecorder = new MediaRecorder(stream);
            const audioChunks = [];

            this.state.audioStream = stream;
            this.state.mediaRecorder = mediaRecorder;
            this.state.recordingDiscardOnStop = false;

            mediaRecorder.addEventListener("dataavailable", event => {
                audioChunks.push(event.data);
            });

            mediaRecorder.addEventListener("stop", async () => {
                // Stop all tracks to release microphone
                stream.getTracks().forEach(track => track.stop());
                if (this.state.audioStream === stream) {
                    this.state.audioStream = null;
                }
                if (this.state.mediaRecorder === mediaRecorder) {
                    this.state.mediaRecorder = null;
                }

                if (this.state.recordingDiscardOnStop) {
                    this.state.recordingDiscardOnStop = false;
                    return;
                }

                const audioBlob = new Blob(audioChunks);
                const buffer = await audioBlob.arrayBuffer();
                this.state.audioEntropy = await CryptoEngine.extractAudioEntropy(buffer);
                this.updateEntropyStats();
                this.notify('Audio entropy recorded', 'success');
            });

            const btn = document.getElementById('btn-record-audio');
            if (!this.state.recordingBtnOriginalMarkup) {
                this.state.recordingBtnOriginalMarkup = btn.innerHTML;
            }
            btn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect></svg> Stop Recording';
            btn.classList.add('recording');
            btn.classList.add('btn-primary');
            btn.classList.remove('btn-outline');

            mediaRecorder.start();

            btn.onclick = () => this.stopAudioRecording(false);

        } catch (err) {
            console.error("Error accessing microphone:", err);
            this.notify('Microphone access denied or unavailable', 'error');
        }
    },

    stopAudioRecording(discard = false) {
        if (discard) {
            this.state.recordingDiscardOnStop = true;
        }
        if (this.state.mediaRecorder && this.state.mediaRecorder.state !== 'inactive') {
            try {
                this.state.mediaRecorder.stop();
            } catch (e) {
                // Ignore stop errors
            }
        }
        if (this.state.audioStream) {
            this.state.audioStream.getTracks().forEach(track => track.stop());
            this.state.audioStream = null;
        }
        this.state.mediaRecorder = null;

        const btn = document.getElementById('btn-record-audio');
        if (btn && this.state.recordingBtnOriginalMarkup) {
            btn.innerHTML = this.state.recordingBtnOriginalMarkup;
        }
        if (btn) {
            btn.classList.remove('recording');
            if (discard) {
                btn.classList.remove('btn-primary');
                btn.classList.add('btn-outline');
            }
            btn.onclick = () => this.recordAudio();
        }
    },

    updateEntropyStats() {
        const imgCount = this.state.images.length;
        const hasAudio = !!this.state.audioEntropy;
        const distinctSources = imgCount + (hasAudio ? 1 : 0);

        document.getElementById('count-images').textContent = imgCount;
        document.getElementById('status-audio').textContent = hasAudio ? 'Active' : 'None';

        const strengthEl = document.getElementById('entropy-strength');
        if (distinctSources === 0) {
            strengthEl.textContent = 'None';
            strengthEl.style.color = 'var(--text-secondary)';
        } else if (distinctSources === 1) {
            strengthEl.textContent = 'Weak';
            strengthEl.style.color = '#ef4444';
        } else if (distinctSources === 2) {
            strengthEl.textContent = 'Moderate';
            strengthEl.style.color = '#f59e0b';
        } else {
            strengthEl.textContent = 'Strong';
            strengthEl.style.color = '#10b981';
        }

        document.getElementById('btn-generate').disabled = (distinctSources === 0);
    },

    async extractEntropy(bitmap) {
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bitmap, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const hashBuffer = await CryptoEngine.sha256(imageData.data.buffer);
        
        // Cleanup
        canvas.width = 0; canvas.height = 0;
        return CryptoEngine.bufferToHex(hashBuffer);
    },

    removeImageSlot(index) {
        if (index < 0 || index >= this.state.images.length) return;
        const [removed] = this.state.images.splice(index, 1);
        if (removed && removed.bitmap && typeof removed.bitmap.close === 'function') {
            try { removed.bitmap.close(); } catch (e) { /* ignore */ }
        }
        this.updateImageSlots();
        this.updateEntropyStats();
    },

    updateImageSlots() {
        const container = document.getElementById('image-slots');
        container.textContent = '';
        this.state.images.forEach((img, idx) => {
            if (!img.bitmap) return;
            const slot = document.createElement('div');
            slot.className = 'slot';
            const canvas = document.createElement('canvas');
            canvas.width = 80;
            canvas.height = 80;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img.bitmap, 0, 0, 80, 80);
            slot.appendChild(canvas);

            const removeBtn = document.createElement('button');
            removeBtn.type = 'button';
            removeBtn.className = 'slot-remove';
            removeBtn.setAttribute('aria-label', 'Remove image');
            removeBtn.textContent = '×';
            removeBtn.onclick = (e) => {
                e.stopPropagation();
                this.removeImageSlot(idx);
            };
            slot.appendChild(removeBtn);

            container.appendChild(slot);
        });
        const empty = document.createElement('div');
        empty.className = 'slot empty';
        empty.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>';
        container.appendChild(empty);
    },

    async initializeVault() {
        console.log('Initializing Vault...');
        document.getElementById('btn-generate').disabled = true;
        this.showView('processing');
        this.updateProgress(10);
        
        try {
            // Extract entropy from each image if not already done
            for (let i = 0; i < this.state.images.length; i++) {
                if (!this.state.images[i].hash) {
                    this.updateProgress(10 + (i / this.state.images.length) * 40);
                    this.state.images[i].hash = await this.extractEntropy(this.state.images[i].bitmap);
                }
            }
            
            this.updateProgress(60);
            
            // Combine all entropy (images + audio)
            let combinedHash = this.state.images.map(img => img.hash).join('') + this.state.audioEntropy;
            
            // If no entropy sources, use system random as fallback (though button should be disabled)
            if (!combinedHash) {
                const random = crypto.getRandomValues(new Uint8Array(32));
                combinedHash = CryptoEngine.bufferToHex(random);
            }

            // Optional secret passphrase (never stored; empty keeps seed identical to legacy behavior)
            const secretInput = document.getElementById('entry-secret-passphrase');
            const secretPassphrase = secretInput ? secretInput.value : '';
            if (secretPassphrase.length > 0) {
                combinedHash += '|passphrase|' + secretPassphrase.normalize('NFC');
            }
            if (secretInput) {
                secretInput.value = '';
            }
            
            // Final master seed derivation
            const finalBuffer = await CryptoEngine.sha256(combinedHash);
            this.state.masterSeed = CryptoEngine.bufferToHex(finalBuffer);
            
            this.updateProgress(85);
            this.cleanupMemory();
            this.updateProgress(100);
            
            setTimeout(() => {
                this.setupDashboard();
                this.showView('dashboard');
                if (this.state.targetTab) {
                    this.switchTab(this.state.targetTab);
                    this.state.targetTab = null;
                }
                this.startSessionTimer();
                console.log('Vault Initialized Successfully');
            }, 800);
        } catch (error) {
            console.error('Vault Initialization Failed:', error);
            this.notify('Initialization failed: ' + error.message, 'error');
            this.showView('entry');
            document.getElementById('btn-generate').disabled = false;
        }
    },

    cleanupMemory() {
        this.state.images.forEach(img => {
            if (img.bitmap && typeof img.bitmap.close === 'function') {
                try {
                    img.bitmap.close();
                } catch (e) {
                    console.warn('Failed to close bitmap', e);
                }
            }
        });
        // Clear bitmap references while keeping hashes
        this.state.images = this.state.images.map(img => ({ hash: img.hash }));
        
        // Reset image-slot canvases to free GPU memory
        const slotCanvases = document.querySelectorAll('#image-slots canvas');
        slotCanvases.forEach(c => {
            c.width = 0;
            c.height = 0;
        });
        console.log('Memory cleaned up');
    },

    // --- Identity Engine ---
    async setupDashboard() {
        const contextSeed = await CryptoEngine.deriveContextSeed(this.state.masterSeed, this.state.context);
        const checksum = await CryptoEngine.calculateChecksum(this.state.masterSeed);
        
        document.getElementById('display-seed').textContent = contextSeed.slice(0, 16) + '...';
        document.getElementById('seed-checksum').textContent = checksum;
        document.getElementById('active-context-display').textContent = this.state.context;
        document.getElementById('banner-context-name').textContent = this.state.context;
        this.state.knownContexts.add(this.state.context);
        
        this.generateShadowIdentity(contextSeed);
        this.generatePassphrase(contextSeed);
        this.generateFingerprint(this.state.masterSeed);
        this.updateStegoCapacity();
        this.updatePasswordStrength();
    },

    async generateShadowIdentity(seed) {
        const prefixes = ['Silent', 'Ghost', 'Neon', 'Cyber', 'Dark', 'Void', 'Zenith', 'Onyx', 'Prism', 'Vector'];
        const suffixes = ['Stalker', 'Runner', 'Protocol', 'Cipher', 'Node', 'Wave', 'Core', 'Link'];
        
        const drng = CryptoEngine.createDRNG(seed);
        const pIdx = Math.floor(drng() * prefixes.length);
        const sIdx = Math.floor(drng() * suffixes.length);
        const hexSuffix = seed.slice(8, 12);
        
        document.getElementById('shadow-username').textContent = `${prefixes[pIdx]}_${suffixes[sIdx]}_${hexSuffix}`;
        document.getElementById('shadow-id').textContent = `ID: ${seed.slice(0, 8)}`;
        this.drawAvatar(seed);
    },

    drawAvatar(seed) {
        const canvas = document.getElementById('avatar-canvas');
        const ctx = canvas.getContext('2d');
        const drng = CryptoEngine.createDRNG(seed);
        
        ctx.clearRect(0, 0, 100, 100);
        ctx.fillStyle = `hsl(${drng() * 360}, 70%, 15%)`;
        ctx.fillRect(0, 0, 100, 100);

        for (let i = 0; i < 6; i++) {
            ctx.fillStyle = `hsl(${drng() * 360}, 60%, 50%)`;
            const x = 10 + drng() * 40;
            const y = 10 + drng() * 80;
            const w = 5 + drng() * 15;
            const h = 5 + drng() * 15;
            ctx.fillRect(x, y, w, h);
            ctx.fillRect(100 - x - w, y, w, h);
        }
    },

    generateFingerprint(seed) {
        const container = document.getElementById('seed-fingerprint');
        container.textContent = '';
        const drng = CryptoEngine.createDRNG(seed);
        for (let i = 0; i < 64; i++) {
            const block = document.createElement('div');
            block.className = 'finger-block';
            block.style.backgroundColor = `hsl(${drng() * 360}, 60%, 50%)`;
            container.appendChild(block);
        }
    },

    updatePasswordStrength() {
        const algoEl = document.getElementById('pass-algo');
        const counterEl = document.getElementById('pass-counter');
        const symbolsEl = document.getElementById('pass-symbols');
        const lenEl = document.getElementById('pass-length');
        const bar = document.getElementById('password-strength-bar');
        const labelEl = document.getElementById('password-strength-label');

        const algo = algoEl ? algoEl.value : 'v2';
        const isV1 = algo === 'v1';
        if (counterEl) counterEl.disabled = isV1;
        if (symbolsEl) symbolsEl.disabled = isV1;

        const len = parseInt(lenEl.value, 10) || 20;
        const allowSymbols = !symbolsEl || symbolsEl.checked;
        const charsetSize = (!isV1 && !allowSymbols) ? 62 : 76;
        const bits = len * Math.log2(charsetSize);

        bar.className = 'strength-bar';
        let tier = 'strong';
        let tierLabel = 'Strong';
        if (bits < 64) {
            tier = 'weak';
            tierLabel = 'Weak';
        } else if (bits < 96) {
            tier = 'medium';
            tierLabel = 'OK';
        }
        bar.classList.add(tier);
        if (labelEl) {
            labelEl.textContent = `~${Math.round(bits)} bits (${tierLabel})`;
            labelEl.className = `strength-label ${tier}`;
        }
    },

    async generatePassword() {
        const service = document.getElementById('service-name').value;
        const user = document.getElementById('username-context').value;
        const len = parseInt(document.getElementById('pass-length').value, 10) || 20;
        const algo = document.getElementById('pass-algo').value;
        const rawCounter = parseInt(document.getElementById('pass-counter').value, 10);
        const counter = Number.isInteger(rawCounter) && rawCounter >= 1 ? rawCounter : 1;
        const allowSymbols = document.getElementById('pass-symbols').checked;

        if (!service || !service.trim()) return this.notify('Service name required', 'error');
        document.getElementById('pass-counter').value = String(counter);

        const contextSeed = await CryptoEngine.deriveContextSeed(this.state.masterSeed, this.state.context);
        let password;
        if (algo === 'v1') {
            password = await CryptoEngine.generatePassword(contextSeed, service, user, len);
        } else {
            password = await CryptoEngine.generatePasswordV2(contextSeed, service, user, len, counter, allowSymbols);
        }
        document.getElementById('derived-password').textContent = password;
        document.getElementById('password-result').classList.remove('hidden');
        this.notify(`Password generated (${algo === 'v1' ? 'Legacy v1' : 'v2'})`, 'success');
    },

    async generatePassphrase(seed) {
        if (!this.state.wordlistLoaded || this.state.wordlist.length === 0) {
            return;
        }
        const s = seed || await CryptoEngine.deriveContextSeed(this.state.masterSeed, this.state.context);
        const count = parseInt(document.getElementById('passphrase-count').value, 10) || 4;
        const phrase = await CryptoEngine.generatePassphrase(s, this.state.wordlist, count);
        document.getElementById('passphrase-result').textContent = phrase;
        const bits = count * Math.log2(this.state.wordlist.length);
        document.getElementById('passphrase-entropy-bits').textContent =
            `Estimated entropy: ~${bits.toFixed(1)} bits (${count} words from ${this.state.wordlist.length}-word list)`;
    },

    async loadWordlist() {
        // Check for global Wordlist from wordlist.js (no weak fallback)
        if (typeof Wordlist !== 'undefined' && Array.isArray(Wordlist) && Wordlist.length > 0) {
            this.state.wordlist = Wordlist;
            this.state.wordlistLoaded = true;
            console.log(`Wordlist loaded: ${Wordlist.length} words`);
        } else {
            this.state.wordlist = [];
            this.state.wordlistLoaded = false;
            const countEl = document.getElementById('passphrase-count');
            const regenBtn = document.getElementById('btn-regen-passphrase');
            const resultEl = document.getElementById('passphrase-result');
            const bitsEl = document.getElementById('passphrase-entropy-bits');
            if (countEl) countEl.disabled = true;
            if (regenBtn) regenBtn.disabled = true;
            if (resultEl) resultEl.textContent = 'Unavailable: Wordlist failed to load.';
            if (bitsEl) bitsEl.textContent = 'Passphrase Forge is disabled because wordlist.js failed to load.';
            this.notify('Wordlist failed to load. Passphrase Forge is disabled.', 'error');
        }
    },

    // --- Vault Engine ---
    clearEncryptResults() {
        this.state.encryptBatchId += 1;
        this.state.encryptResults.forEach(item => {
            if (item && item.url) {
                this.revokeObjectUrl(item.url);
            }
        });
        this.state.encryptResults = [];
        const list = document.getElementById('encrypt-results-list');
        if (list) list.textContent = '';
        const zone = document.getElementById('encrypt-results-zone');
        if (zone) zone.classList.add('hidden');
        const downloadAllBtn = document.getElementById('btn-encrypt-download-all');
        if (downloadAllBtn) downloadAllBtn.classList.add('hidden');
    },

    triggerObjectUrlDownload(url, filename) {
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        a.remove();
    },

    async downloadAllEncryptedFiles() {
        const batchId = this.state.encryptBatchId;
        const ready = this.state.encryptResults.filter(item => item.ok && item.url);
        if (ready.length === 0) return;

        const btn = document.getElementById('btn-encrypt-download-all');
        if (btn) btn.disabled = true;
        try {
            for (let i = 0; i < ready.length; i++) {
                if (this.state.encryptBatchId !== batchId || !this.isDashboardActive()) {
                    return;
                }
                this.triggerObjectUrlDownload(ready[i].url, ready[i].outputName);
                if (i < ready.length - 1) {
                    await new Promise(resolve => setTimeout(resolve, 800));
                }
            }
            this.notify(`Triggered ${ready.length} file download(s)`, 'success');
        } finally {
            if (btn && this.state.encryptBatchId === batchId) {
                btn.disabled = false;
            }
        }
    },

    handleEncryptFiles(files) {
        this.state.encryptFiles = Array.from(files || []);
        const list = document.getElementById('encrypt-file-list');
        list.textContent = '';
        let totalSize = 0;
        this.state.encryptFiles.forEach(f => {
            totalSize += f.size;
            const item = document.createElement('div');
            item.className = 'file-item';
            const nameSpan = document.createElement('span');
            nameSpan.textContent = f.name;
            const sizeSpan = document.createElement('span');
            sizeSpan.textContent = `${(f.size / 1024).toFixed(1)} KB`;
            item.appendChild(nameSpan);
            item.appendChild(sizeSpan);
            list.appendChild(item);
        });
        
        if (totalSize > 50 * 1024 * 1024) {
            this.notify('Warning: Large batch (>50MB). May be slow on mobile.', 'info');
        }
        document.getElementById('encrypt-file-info').classList.toggle('hidden', this.state.encryptFiles.length === 0);
    },

    async encryptFilesBatch() {
        if (this.state.encryptFiles.length === 0) return;
        this.clearEncryptResults();
        this.notify(`Encrypting ${this.state.encryptFiles.length} file(s)...`, 'info');
        
        const contextSeed = await CryptoEngine.deriveContextSeed(this.state.masterSeed, this.state.context);
        const key = await CryptoEngine.deriveKey(contextSeed, 'file-vault');

        const results = [];
        for (const file of this.state.encryptFiles) {
            try {
                const buffer = await file.arrayBuffer();
                const encrypted = await CryptoEngine.encryptFileV2(
                    new Uint8Array(buffer),
                    file.name,
                    key,
                    this.state.context
                );
                const randomHex = CryptoEngine.bufferToHex(crypto.getRandomValues(new Uint8Array(4)));
                const outputName = `locked_${randomHex}.vault`;
                const blob = new Blob([encrypted], { type: 'application/octet-stream' });
                const url = this.trackObjectUrl(URL.createObjectURL(blob));
                results.push({
                    ok: true,
                    originalName: file.name,
                    outputName,
                    url,
                    size: encrypted.byteLength
                });
            } catch (err) {
                results.push({
                    ok: false,
                    originalName: file.name,
                    error: (err && err.message) ? err.message : 'Encryption failed'
                });
            }
        }

        this.state.encryptResults = results;
        const listEl = document.getElementById('encrypt-results-list');
        listEl.textContent = '';

        let successCount = 0;
        results.forEach(item => {
            const row = document.createElement('div');
            row.className = 'encrypt-result-item';

            const meta = document.createElement('div');
            meta.className = 'encrypt-result-meta';

            const origSpan = document.createElement('span');
            origSpan.className = 'encrypt-result-name';
            origSpan.textContent = item.originalName;
            meta.appendChild(origSpan);

            if (item.ok) {
                successCount += 1;
                const subSpan = document.createElement('span');
                subSpan.className = 'encrypt-result-sub';
                subSpan.textContent = `${item.outputName} (${(item.size / 1024).toFixed(1)} KB)`;
                meta.appendChild(subSpan);
                row.appendChild(meta);

                const dlBtn = document.createElement('button');
                dlBtn.type = 'button';
                dlBtn.className = 'btn-copy';
                dlBtn.textContent = 'Download';
                dlBtn.onclick = () => this.triggerObjectUrlDownload(item.url, item.outputName);
                row.appendChild(dlBtn);
            } else {
                const errSpan = document.createElement('span');
                errSpan.className = 'encrypt-result-error';
                errSpan.textContent = item.error;
                meta.appendChild(errSpan);
                row.appendChild(meta);
            }

            listEl.appendChild(row);
        });

        document.getElementById('encrypt-results-zone').classList.remove('hidden');
        document.getElementById('btn-encrypt-download-all').classList.toggle('hidden', successCount === 0);

        if (successCount === results.length) {
            this.notify(`Encrypted ${successCount} file(s). Ready to download.`, 'success');
        } else if (successCount > 0) {
            this.notify(`Encrypted ${successCount} of ${results.length} file(s).`, 'warning');
        } else {
            this.notify('Batch encryption failed for all selected files.', 'error');
        }
    },

    handleDecryptFile(file) {
        if (!file) return;
        this.state.decryptFile = file;
        document.getElementById('decrypt-file-name').textContent = file.name;
        document.getElementById('decrypt-file-info').classList.remove('hidden');
        document.getElementById('decrypt-success').classList.add('hidden');
        document.getElementById('decrypt-error').classList.add('hidden');
    },

    async findMatchingProfileForTag(targetTag) {
        const candidates = new Set(['personal', 'work', 'ghost', 'custom']);
        this.state.knownContexts.forEach(ctx => candidates.add(ctx));

        const select = document.getElementById('profile-context');
        if (select) {
            Array.from(select.options).forEach(opt => {
                if (opt.value) candidates.add(opt.value);
            });
        }

        const customInput = document.getElementById('custom-profile-name');
        if (customInput && customInput.value.trim()) {
            const norm = this.normalizeCustomProfileName(customInput.value);
            if (norm) candidates.add(`custom:${norm}`);
        }

        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith('vault_note_')) {
                const rest = k.slice('vault_note_'.length);
                if (rest) {
                    candidates.add(rest);
                    const stripped = rest.replace(/_[0-9a-f]{8}$/i, '');
                    if (stripped) candidates.add(stripped);
                }
            }
        }

        for (const candidate of candidates) {
            const tag = await CryptoEngine.computeContextTag(candidate);
            if (CryptoEngine.tagsEqual(tag, targetTag)) {
                return candidate;
            }
        }
        return null;
    },

    async decryptFile() {
        if (!this.state.decryptFile) return;
        document.getElementById('decrypt-success').classList.add('hidden');
        document.getElementById('decrypt-error').classList.add('hidden');
        this.notify('Decrypting...', 'info');
        
        const contextSeed = await CryptoEngine.deriveContextSeed(this.state.masterSeed, this.state.context);
        const key = await CryptoEngine.deriveKey(contextSeed, 'file-vault');

        try {
            const buffer = await this.state.decryptFile.arrayBuffer();
            const bytes = new Uint8Array(buffer);

            if (CryptoEngine.isFileV2(bytes)) {
                const header = CryptoEngine.parseFileV2Header(bytes);
                const currentTag = await CryptoEngine.computeContextTag(this.state.context);
                if (!CryptoEngine.tagsEqual(header.contextTag, currentTag)) {
                    const matchedProfile = await this.findMatchingProfileForTag(header.contextTag);
                    if (matchedProfile) {
                        this.showDecryptError(`This file was locked under the '${matchedProfile}' profile. Switch profile and retry.`);
                    } else {
                        this.showDecryptError('This file was locked under a different profile. Switch profile and retry.');
                    }
                    return;
                }

                const { filename, data } = await CryptoEngine.decryptFileV2(bytes, key);
                const safeName = (filename || '').replace(/[\\/]/g, '_').trim() || 'decrypted_file';
                this.downloadBlob(new Blob([data]), safeName);
                document.getElementById('decrypt-success').classList.remove('hidden');
                this.notify('Decryption successful', 'success');
                return;
            }

            // Legacy .vault format (no EVF2 magic)
            const decrypted = await CryptoEngine.decrypt(bytes, key);
            const originalName = this.state.decryptFile.name.replace(/\.vault$/, '') || 'decrypted_file';
            this.downloadBlob(new Blob([decrypted]), originalName);
            document.getElementById('decrypt-success').classList.remove('hidden');
            this.notify('Decryption successful', 'success');
        } catch (e) {
            this.showDecryptError('Wrong seed, wrong profile, or damaged file.');
        }
    },

    showDecryptError(msg) {
        const err = document.getElementById('decrypt-error');
        document.getElementById('decrypt-error-text').textContent = msg;
        err.classList.remove('hidden');
        this.notify(msg, 'error');
    },

    async encryptText() {
        const text = document.getElementById('text-locker-input').value;
        if (!text) return;
        const contextSeed = await CryptoEngine.deriveContextSeed(this.state.masterSeed, this.state.context);
        const key = await CryptoEngine.deriveKey(contextSeed, 'text-locker');
        const encrypted = await CryptoEngine.encrypt(new TextEncoder().encode(text), key);
        document.getElementById('text-locker-output').textContent = CryptoEngine.bufferToHex(encrypted);
        document.getElementById('text-locker-result').classList.remove('hidden');
        document.getElementById('text-locker-error').classList.add('hidden');
        this.notify('Text encrypted', 'success');
    },

    async decryptText() {
        const hex = document.getElementById('text-locker-input').value.trim();
        if (!hex) return;
        const contextSeed = await CryptoEngine.deriveContextSeed(this.state.masterSeed, this.state.context);
        const key = await CryptoEngine.deriveKey(contextSeed, 'text-locker');
        try {
            const decrypted = await CryptoEngine.decrypt(CryptoEngine.hexToBytes(hex), key);
            document.getElementById('text-locker-output').textContent = new TextDecoder().decode(decrypted);
            document.getElementById('text-locker-result').classList.remove('hidden');
            document.getElementById('text-locker-error').classList.add('hidden');
            this.notify('Text decrypted', 'success');
        } catch (e) {
            document.getElementById('text-locker-error').classList.remove('hidden');
            this.notify('Decryption failed', 'error');
        }
    },

    safeSetLocalStorage(key, value) {
        try {
            localStorage.setItem(key, value);
            return true;
        } catch (e) {
            this.notify('Failed to write to local storage (quota exceeded or storage blocked).', 'error');
            return false;
        }
    },

    async getNoteStorageKey(context = this.state.context) {
        const checksum = await CryptoEngine.calculateChecksum(this.state.masterSeed);
        return `vault_note_${context}_${checksum}`;
    },

    async saveNote() {
        if (!this.state.masterSeed) return;
        const note = document.getElementById('vault-notes').value;
        const storageKey = await this.getNoteStorageKey(this.state.context);

        if (localStorage.getItem(storageKey) !== null) {
            const confirmed = await this.confirmDialog({
                title: 'Overwrite Saved Note?',
                message: `A saved note already exists for the "${this.state.context}" profile under this vault. Overwrite it?`,
                confirmLabel: 'Overwrite',
                cancelLabel: 'Cancel'
            });
            if (!confirmed) return;
        }

        const contextSeed = await CryptoEngine.deriveContextSeed(this.state.masterSeed, this.state.context);
        const key = await CryptoEngine.deriveKey(contextSeed, 'notes-vault');
        const encrypted = await CryptoEngine.encrypt(new TextEncoder().encode(note), key);
        if (this.safeSetLocalStorage(storageKey, CryptoEngine.bufferToHex(encrypted))) {
            this.notify('Note saved encrypted', 'success');
        }
    },

    async loadNote() {
        if (!this.state.masterSeed) return;
        const storageKey = await this.getNoteStorageKey(this.state.context);
        const legacyKey = `vault_note_${this.state.context}`;

        let stored = localStorage.getItem(storageKey);
        let fromLegacy = false;
        if (!stored) {
            stored = localStorage.getItem(legacyKey);
            fromLegacy = Boolean(stored);
        }
        if (!stored) return this.notify('No saved note for this context', 'info');

        const contextSeed = await CryptoEngine.deriveContextSeed(this.state.masterSeed, this.state.context);
        const key = await CryptoEngine.deriveKey(contextSeed, 'notes-vault');
        try {
            const decrypted = await CryptoEngine.decrypt(CryptoEngine.hexToBytes(stored), key);
            document.getElementById('vault-notes').value = new TextDecoder().decode(decrypted);
            if (fromLegacy) {
                this.safeSetLocalStorage(storageKey, stored);
            }
            this.notify('Note loaded', 'success');
        } catch (e) {
            this.notify('Failed to decrypt note', 'error');
        }
    },

    // --- Ghost Layer ---
    switchStegoMode(mode) {
        this.state.stegoMode = mode;
        document.querySelectorAll('.stego-mode-toggle .mode-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.mode === mode));
        document.getElementById('stego-encode-zone').classList.toggle('hidden', mode !== 'encode');
        document.getElementById('stego-decode-zone').classList.toggle('hidden', mode !== 'decode');
    },

    updateStegoChannelUI() {
        const channel = document.getElementById('stego-channel').value;
        document.getElementById('stego-alpha-hint').classList.toggle('hidden', channel !== 'alpha');
    },

    async setStegoCover(file, { silent = false } = {}) {
        if (!file) return;
        const bitmap = await this.getBitmap(file);
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bitmap, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const blueUsableBits = LSBSteganography.countUsableBits(imageData.data, 'blue');
        const alphaUsableBits = LSBSteganography.countUsableBits(imageData.data, 'alpha');
        canvas.width = 0;
        canvas.height = 0;

        if (this.state.stegoCover) {
            if (this.state.stegoCover.bitmap && typeof this.state.stegoCover.bitmap.close === 'function') {
                try { this.state.stegoCover.bitmap.close(); } catch (e) { /* ignore */ }
            }
            if (this.state.stegoCover.url) {
                this.revokeObjectUrl(this.state.stegoCover.url);
            }
        }

        const coverUrl = this.trackObjectUrl(URL.createObjectURL(file));
        this.state.stegoCover = {
            bitmap,
            url: coverUrl,
            name: file.name || 'cover_image',
            width: bitmap.width,
            height: bitmap.height,
            blueUsableBits,
            alphaUsableBits
        };

        document.getElementById('stego-cover-name').textContent = `${this.state.stegoCover.name} (${bitmap.width}×${bitmap.height})`;
        this.updateStegoCapacity();
        if (!silent) {
            this.notify('Cover image loaded', 'success');
        }
    },

    async handleStegoCoverFile(file) {
        if (!file) return;
        try {
            await this.setStegoCover(file);
        } catch (e) {
            this.notify('Failed to load cover image', 'error');
        }
    },

    async handleStegoFile(file) {
        if (!file) return;
        let previewUrl = null;
        try {
            const bitmap = await this.getBitmap(file);
            if (this.state.stegoBitmap && typeof this.state.stegoBitmap.close === 'function') {
                try { this.state.stegoBitmap.close(); } catch (e) { /* ignore */ }
            }
            this.state.stegoBitmap = bitmap;
            if (this.state.stegoDecodeUrl) {
                this.revokeObjectUrl(this.state.stegoDecodeUrl);
                this.state.stegoDecodeUrl = null;
            }
            previewUrl = URL.createObjectURL(file);
            this.state.stegoDecodeUrl = this.trackObjectUrl(previewUrl);
            document.getElementById('stego-decode-name').textContent = `${file.name} (${bitmap.width}×${bitmap.height})`;
            // Decode does not require keeping the object URL alive once bitmap is extracted
            this.revokeObjectUrl(this.state.stegoDecodeUrl);
            this.state.stegoDecodeUrl = null;
            this.notify('Stego PNG loaded', 'success');
        } catch (e) {
            if (previewUrl) this.revokeObjectUrl(previewUrl);
            this.notify('Failed to load stego image', 'error');
        }
    },

    updateStegoCapacity() {
        const channel = document.getElementById('stego-channel').value;
        const encrypt = document.getElementById('stego-encrypt-toggle').checked;
        const message = document.getElementById('stego-message').value;

        let maxBytes = 0;
        if (this.state.stegoCover) {
            const usableBits = channel === 'alpha'
                ? this.state.stegoCover.alphaUsableBits
                : this.state.stegoCover.blueUsableBits;
            maxBytes = LSBSteganography.calculateCapacityFromUsableBits(usableBits);
        }

        const utf8Len = new TextEncoder().encode(message).length;
        const AES_GCM_OVERHEAD = 28; // 12-byte IV + 16-byte auth tag
        const usedBytes = utf8Len === 0 ? 0 : (encrypt ? utf8Len + AES_GCM_OVERHEAD : utf8Len);

        const usedEl = document.getElementById('stego-used-bytes');
        const maxEl = document.getElementById('stego-capacity');
        usedEl.textContent = usedBytes;
        maxEl.textContent = maxBytes;
        usedEl.classList.toggle('capacity-over', usedBytes > maxBytes && usedBytes > 0);
    },

    async processStego() {
        const message = document.getElementById('stego-message').value;
        const channel = document.getElementById('stego-channel').value;
        const encrypt = document.getElementById('stego-encrypt-toggle').checked;
        const cover = this.state.stegoCover;

        if (!cover || !cover.bitmap) {
            return this.notify('Select a cover image first', 'error');
        }
        if (!message) {
            return this.notify('Enter a message to embed', 'error');
        }

        const canvas = document.createElement('canvas');
        canvas.width = cover.bitmap.width;
        canvas.height = cover.bitmap.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(cover.bitmap, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

        try {
            const utf8Bytes = new TextEncoder().encode(message);
            let payload = utf8Bytes;
            let flags = 0;

            if (encrypt) {
                if (!this.state.masterSeed) {
                    throw new Error('Active vault required to encrypt message.');
                }
                const contextSeed = await CryptoEngine.deriveContextSeed(this.state.masterSeed, this.state.context);
                const key = await CryptoEngine.deriveKey(contextSeed, 'ghost-layer');
                payload = await CryptoEngine.encrypt(utf8Bytes, key);
                flags = LSBSteganography.FLAG_ENCRYPTED;
            }

            const encodedData = LSBSteganography.encode(imageData.data, payload, channel, flags);
            ctx.putImageData(new ImageData(encodedData, canvas.width, canvas.height), 0, 0);

            const blob = await new Promise((resolve, reject) => {
                canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Failed to encode PNG output'))), 'image/png');
            });

            if (this.state.stegoOutputUrl) {
                this.revokeObjectUrl(this.state.stegoOutputUrl);
            }
            const outputUrl = this.trackObjectUrl(URL.createObjectURL(blob));
            this.state.stegoOutputUrl = outputUrl;

            document.getElementById('stego-input-preview').src = cover.url;
            document.getElementById('stego-output-img').src = outputUrl;
            document.getElementById('btn-download-stego').href = outputUrl;
            document.getElementById('stego-result').classList.remove('hidden');
            this.notify(encrypt ? 'Encrypted message embedded successfully' : 'Message embedded successfully', 'success');
        } catch (e) {
            this.notify(e.message || 'Failed to embed message', 'error');
        } finally {
            canvas.width = 0;
            canvas.height = 0;
        }
    },

    async decodeStego() {
        const channel = document.getElementById('stego-channel').value;
        const tryLegacy = document.getElementById('stego-legacy-v1').checked;
        const bitmap = this.state.stegoBitmap;
        if (!bitmap) return this.notify('Upload a stego PNG first', 'error');

        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bitmap, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        canvas.width = 0;
        canvas.height = 0;

        let decoded = null;
        try {
            decoded = LSBSteganography.decode(imageData.data, channel);
        } catch (e) {
            if (tryLegacy) {
                const legacyMessage = LSBSteganography.decodeLegacyV1(imageData.data, channel);
                if (legacyMessage) {
                    document.getElementById('stego-message').value = legacyMessage;
                    this.updateStegoCapacity();
                    this.switchStegoMode('encode');
                    this.notify('Message extracted using legacy v1 format', 'warning');
                    return;
                }
            }
            this.notify('No valid hidden message found (image may have been recompressed or edited). Brave Shields / Firefox resistFingerprinting can also corrupt canvas reads.', 'error');
            return;
        }

        if (decoded.encrypted) {
            if (!this.state.masterSeed) {
                this.notify('Decryption failed: wrong seed/profile (no active vault).', 'error');
                return;
            }
            try {
                const contextSeed = await CryptoEngine.deriveContextSeed(this.state.masterSeed, this.state.context);
                const key = await CryptoEngine.deriveKey(contextSeed, 'ghost-layer');
                const plaintextBuffer = await CryptoEngine.decrypt(decoded.payload, key);
                const message = new TextDecoder('utf-8', { fatal: true }).decode(plaintextBuffer);
                document.getElementById('stego-message').value = message;
                this.updateStegoCapacity();
                this.switchStegoMode('encode');
                this.notify('Encrypted message decrypted and extracted', 'success');
            } catch (e) {
                this.notify('Decryption failed: wrong seed/profile for this hidden message.', 'error');
            }
            return;
        }

        try {
            const message = new TextDecoder('utf-8', { fatal: true }).decode(decoded.payload);
            document.getElementById('stego-message').value = message;
            this.updateStegoCapacity();
            this.switchStegoMode('encode');
            this.notify('Message extracted successfully', 'success');
        } catch (e) {
            this.notify('No valid hidden message found (image may have been recompressed or edited). Brave Shields / Firefox resistFingerprinting can also corrupt canvas reads.', 'error');
        }
    },

    // --- Tools ---
    exportQRPreview() {
        try {
            const canvas = document.getElementById('qr-canvas');
            CryptoEngine.generateQR(this.state.masterSeed, canvas, 240);
            document.getElementById('export-preview-zone').classList.remove('hidden');
            document.getElementById('qr-container').classList.remove('hidden');
            document.getElementById('json-preview-container').classList.add('hidden');
            this.notify('QR Preview generated', 'success');
        } catch (e) {
            this.notify('QR generation failed: ' + e.message, 'error');
        }
    },

    downloadQR() {
        const canvas = document.getElementById('qr-canvas');
        if (!canvas || !canvas.width) return;
        canvas.toBlob((blob) => {
            if (!blob) {
                this.notify('Failed to export QR image', 'error');
                return;
            }
            this.downloadBlob(blob, 'vault_seed_qr.png');
            this.notify('QR Seed downloaded', 'success');
        }, 'image/png');
    },

    async exportJSONPreview() {
        const checksum = await CryptoEngine.calculateChecksum(this.state.masterSeed);
        const data = {
            seed: this.state.masterSeed,
            checksum: checksum,
            version: APP_VERSION,
            timestamp: Date.now()
        };
        const json = JSON.stringify(data, null, 2);
        document.getElementById('json-preview-text').textContent = json;
        document.getElementById('export-preview-zone').classList.remove('hidden');
        document.getElementById('json-preview-container').classList.remove('hidden');
        document.getElementById('qr-container').classList.add('hidden');
        this.state.exportData = data;
        this.notify('JSON Preview generated', 'success');
    },

    downloadJSON() {
        if (!this.state.exportData) return;
        this.downloadBlob(new Blob([JSON.stringify(this.state.exportData, null, 2)], { type: 'application/json' }), 'vault_export.json');
        this.notify('JSON Exported', 'success');
    },

    async parseSeedInput(rawInput) {
        const trimmed = String(rawInput ?? '').trim();
        if (!trimmed) {
            return { empty: true, valid: false };
        }

        if (trimmed.startsWith('{')) {
            let parsed;
            try {
                parsed = JSON.parse(trimmed);
            } catch (e) {
                return { valid: false, error: 'Invalid JSON format' };
            }

            if (!parsed || typeof parsed !== 'object' || typeof parsed.seed !== 'string') {
                return { valid: false, error: 'Invalid JSON: missing "seed" field' };
            }

            const normalizedSeed = CryptoEngine.normalizeSeed(parsed.seed);
            if (!/^[0-9a-f]{64}$/.test(normalizedSeed)) {
                return { valid: false, error: 'Invalid JSON seed: Must be 64-char hex' };
            }

            const computedChecksum = await CryptoEngine.calculateChecksum(normalizedSeed);
            if ('checksum' in parsed) {
                const providedChecksum = CryptoEngine.normalizeSeed(parsed.checksum);
                if (!providedChecksum || providedChecksum !== computedChecksum) {
                    return { valid: false, error: 'Checksum mismatch: JSON seed does not match checksum' };
                }
            }

            return {
                valid: true,
                seed: normalizedSeed,
                checksum: computedChecksum,
                fromJson: true
            };
        }

        const normalized = CryptoEngine.normalizeSeed(trimmed);
        if (!/^[0-9a-f]{64}$/.test(normalized)) {
            return { valid: false, error: 'Invalid format: Must be 64-char hex or vault JSON' };
        }

        const checksum = await CryptoEngine.calculateChecksum(normalized);
        return {
            valid: true,
            seed: normalized,
            checksum,
            fromJson: false
        };
    },

    async validateImportSeed(seed, msgEl = document.getElementById('import-validation-msg')) {
        const msg = msgEl || document.getElementById('import-validation-msg');
        const result = await this.parseSeedInput(seed);

        if (result.empty) {
            msg.textContent = '';
            msg.className = 'validation-msg hidden';
            return false;
        }

        msg.classList.remove('hidden');
        if (!result.valid) {
            msg.textContent = result.error;
            msg.className = 'validation-msg error';
            return false;
        }

        msg.textContent = result.fromJson
            ? `Valid JSON Seed. Checksum verified: ${result.checksum}`
            : `Valid Seed. Checksum: ${result.checksum}`;
        msg.className = 'validation-msg success';
        return true;
    },

    async importSeed(inputEl = document.getElementById('import-seed-input'), msgEl = document.getElementById('import-validation-msg')) {
        const input = inputEl || document.getElementById('import-seed-input');
        const parsed = await this.parseSeedInput(input.value);
        await this.validateImportSeed(input.value, msgEl);

        if (parsed.valid) {
            this.state.masterSeed = parsed.seed;
            input.value = '';
            if (msgEl) {
                msgEl.textContent = '';
                msgEl.className = 'validation-msg hidden';
            }
            await this.setupDashboard();
            this.showView('dashboard');
            this.startSessionTimer();
            this.notify('Seed imported successfully', 'success');
        } else {
            this.notify(parsed.error || 'Please enter a valid seed', 'error');
        }
    },

    async splitSeed() {
        try {
            const parts = await CryptoEngine.splitSeed(this.state.masterSeed);
            document.getElementById('seed-part-1').textContent = parts.part1;
            document.getElementById('seed-part-2').textContent = parts.part2;
            document.getElementById('split-result').classList.remove('hidden');
            document.getElementById('reconstruct-zone').classList.add('hidden');
            this.notify('Seed split into 2 checksummed parts', 'success');
        } catch (e) {
            this.notify('Failed to split seed: ' + e.message, 'error');
        }
    },

    async reconstructSeed() {
        const p1 = CryptoEngine.normalizeSeed(document.getElementById('reconstruct-part-1').value);
        const p2 = CryptoEngine.normalizeSeed(document.getElementById('reconstruct-part-2').value);
        if (!p1 || !p2) return this.notify('Both parts required', 'error');
        try {
            const { seed, isLegacy } = await CryptoEngine.reconstructSeed(p1, p2);
            const normalizedSeed = CryptoEngine.normalizeSeed(seed);
            if (/^[0-9a-f]{64}$/.test(normalizedSeed)) {
                this.state.masterSeed = normalizedSeed;
                document.getElementById('reconstruct-part-1').value = '';
                document.getElementById('reconstruct-part-2').value = '';
                await this.setupDashboard();
                this.showView('dashboard');
                this.startSessionTimer();
                if (isLegacy) {
                    this.notify('Seed reconstructed from legacy parts. Warning: raw 64-hex parts cannot be verified with checksums.', 'warning');
                } else {
                    this.notify('Seed reconstructed and verified successfully', 'success');
                }
            } else {
                this.notify('Invalid reconstructed seed', 'error');
            }
        } catch (e) {
            this.notify('Reconstruction failed: ' + e.message, 'error');
        }
    },

    // --- In-Page Dialogs ---
    requestBackupPassphrase({ title, hint, confirm = false, confirmLabel = 'Continue' }) {
        return new Promise((resolve) => {
            const modal = document.getElementById('passphrase-modal');
            const titleEl = document.getElementById('passphrase-modal-title');
            const hintEl = document.getElementById('passphrase-modal-hint');
            const input1 = document.getElementById('backup-passphrase-1');
            const input2 = document.getElementById('backup-passphrase-2');
            const confirmGroup = document.getElementById('backup-passphrase-confirm-group');
            const errorEl = document.getElementById('passphrase-modal-error');
            const btnCancel = document.getElementById('btn-passphrase-cancel');
            const btnConfirm = document.getElementById('btn-passphrase-confirm');

            titleEl.textContent = title;
            hintEl.textContent = hint;
            btnConfirm.textContent = confirmLabel;
            confirmGroup.classList.toggle('hidden', !confirm);
            input1.value = '';
            input2.value = '';
            errorEl.textContent = '';
            errorEl.classList.add('hidden');

            const finish = (value) => {
                input1.value = '';
                input2.value = '';
                errorEl.textContent = '';
                errorEl.classList.add('hidden');
                modal.classList.remove('active');
                btnConfirm.onclick = null;
                btnCancel.onclick = null;
                input1.onkeydown = null;
                input2.onkeydown = null;
                document.removeEventListener('keydown', onEscape);
                if (this.state.activeDialogCancel === cancel) {
                    this.state.activeDialogCancel = null;
                }
                resolve(value);
            };

            const cancel = () => finish(null);

            const submit = () => {
                const p1 = input1.value;
                const p2 = input2.value;
                if (!p1) {
                    errorEl.textContent = 'Passphrase cannot be empty.';
                    errorEl.classList.remove('hidden');
                    input1.focus();
                    return;
                }
                if (confirm && p1 !== p2) {
                    errorEl.textContent = 'Passphrases do not match.';
                    errorEl.classList.remove('hidden');
                    input2.focus();
                    return;
                }
                finish(p1);
            };

            const onEscape = (e) => {
                if (e.key === 'Escape') cancel();
            };

            const onEnter = (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    submit();
                }
            };

            this.state.activeDialogCancel = cancel;
            btnCancel.onclick = cancel;
            btnConfirm.onclick = submit;
            input1.onkeydown = onEnter;
            input2.onkeydown = onEnter;
            document.addEventListener('keydown', onEscape);

            modal.classList.add('active');
            input1.focus();
        });
    },

    confirmDialog({ title, message, confirmLabel = 'Overwrite', cancelLabel = 'Skip Existing' }) {
        return new Promise((resolve) => {
            const modal = document.getElementById('confirm-modal');
            const titleEl = document.getElementById('confirm-modal-title');
            const msgEl = document.getElementById('confirm-modal-message');
            const btnCancel = document.getElementById('btn-confirm-cancel');
            const btnOk = document.getElementById('btn-confirm-ok');

            titleEl.textContent = title;
            msgEl.textContent = message;
            btnOk.textContent = confirmLabel;
            btnCancel.textContent = cancelLabel;

            const finish = (accepted) => {
                modal.classList.remove('active');
                btnOk.onclick = null;
                btnCancel.onclick = null;
                document.removeEventListener('keydown', onEscape);
                if (this.state.activeDialogCancel === cancel) {
                    this.state.activeDialogCancel = null;
                }
                resolve(accepted);
            };

            const cancel = () => finish(false);
            const onEscape = (e) => {
                if (e.key === 'Escape') cancel();
            };

            this.state.activeDialogCancel = cancel;
            btnCancel.onclick = cancel;
            btnOk.onclick = () => finish(true);
            document.addEventListener('keydown', onEscape);

            modal.classList.add('active');
            btnOk.focus();
        });
    },

    normalizeCustomProfileName(raw) {
        return String(raw ?? '').trim().toLowerCase().normalize('NFC');
    },

    applyCustomProfile() {
        const input = document.getElementById('custom-profile-name');
        const name = this.normalizeCustomProfileName(input ? input.value : '');
        const nextContext = name ? `custom:${name}` : 'custom';
        this.syncProfileDropdown(nextContext);
        this.notify(`Switched to ${this.state.context} context`, 'info');
        this.setupDashboard();
    },

    syncProfileDropdown(context) {
        const select = document.getElementById('profile-context');
        const customGroup = document.getElementById('custom-profile-group');
        const customInput = document.getElementById('custom-profile-name');
        const raw = (typeof context === 'string' && context.trim()) ? context.trim() : 'personal';

        let resolved = raw;
        if (raw === 'personal' || raw === 'work' || raw === 'ghost') {
            select.value = raw;
            if (customGroup) customGroup.classList.add('hidden');
            if (customInput) customInput.value = '';
        } else if (raw === 'custom') {
            select.value = 'custom';
            if (customGroup) customGroup.classList.remove('hidden');
            if (customInput) customInput.value = '';
        } else if (raw.startsWith('custom:')) {
            const sub = this.normalizeCustomProfileName(raw.slice('custom:'.length));
            resolved = sub ? `custom:${sub}` : 'custom';
            select.value = 'custom';
            if (customGroup) customGroup.classList.remove('hidden');
            if (customInput) customInput.value = sub;
        } else {
            const hasOption = Array.from(select.options).some(opt => opt.value === raw);
            if (!hasOption) {
                const option = document.createElement('option');
                option.value = raw;
                option.textContent = raw;
                select.appendChild(option);
            }
            select.value = raw;
            if (customGroup) customGroup.classList.add('hidden');
            if (customInput) customInput.value = '';
        }

        this.state.context = resolved;
        this.state.knownContexts.add(resolved);
        const activeEl = document.getElementById('active-context-display');
        if (activeEl) activeEl.textContent = resolved;
        const bannerCtxEl = document.getElementById('banner-context-name');
        if (bannerCtxEl) bannerCtxEl.textContent = resolved;
    },

    async restoreBackupNotes(notesObj) {
        if (!notesObj || typeof notesObj !== 'object') return;
        const entries = Object.entries(notesObj).filter(
            ([ctx, val]) => typeof ctx === 'string' && ctx.length > 0 && typeof val === 'string'
        );
        if (entries.length === 0) return;

        const conflicts = entries
            .map(([ctx]) => ctx)
            .filter(ctx => localStorage.getItem(`vault_note_${ctx}`) !== null);

        let allowOverwrite = true;
        if (conflicts.length > 0) {
            allowOverwrite = await this.confirmDialog({
                title: 'Overwrite Existing Notes?',
                message: `Saved notes already exist locally for: ${conflicts.join(', ')}. Overwrite them with the notes from this backup?`,
                confirmLabel: 'Overwrite Notes',
                cancelLabel: 'Skip Existing'
            });
        }

        entries.forEach(([ctx, val]) => {
            const key = `vault_note_${ctx}`;
            if (allowOverwrite || localStorage.getItem(key) === null) {
                this.safeSetLocalStorage(key, val);
            }
        });
    },

    async exportBackup() {
        if (!this.state.masterSeed) {
            return this.notify('No active vault to back up', 'error');
        }

        const passphrase = await this.requestBackupPassphrase({
            title: 'Export Encrypted Backup',
            hint: 'Enter a backup passphrase twice. It will be required to restore this backup.',
            confirm: true,
            confirmLabel: 'Encrypt & Export'
        });
        if (!passphrase) return;

        this.notify('Preparing encrypted backup...', 'info');

        const notes = {};
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith('vault_note_')) {
                const ctx = k.slice('vault_note_'.length);
                const val = localStorage.getItem(k);
                if (ctx && val !== null) {
                    notes[ctx] = val;
                }
            }
        }

        const backupData = {
            seed: this.state.masterSeed,
            notes,
            context: this.state.context,
            version: APP_VERSION,
            timestamp: Date.now()
        };

        try {
            const plaintext = new TextEncoder().encode(JSON.stringify(backupData));
            const encrypted = await CryptoEngine.encryptBackupV2(plaintext, passphrase);
            this.downloadBlob(new Blob([encrypted]), `vault_backup_${Date.now()}.evb`);
            this.notify('Backup exported successfully', 'success');
        } catch (e) {
            this.notify('Backup export failed: ' + e.message, 'error');
        }
    },

    async importBackup(file) {
        if (!file) return;

        try {
            const buffer = await file.arrayBuffer();
            const bytes = new Uint8Array(buffer);

            if (CryptoEngine.isBackupV2(bytes)) {
                const passphrase = await this.requestBackupPassphrase({
                    title: 'Import Encrypted Backup',
                    hint: 'Enter the passphrase used to encrypt this EVB2 backup.',
                    confirm: false,
                    confirmLabel: 'Decrypt & Restore'
                });
                if (!passphrase) return;

                this.notify('Decrypting backup...', 'info');
                const decrypted = await CryptoEngine.decryptBackupV2(bytes, passphrase);
                const data = JSON.parse(new TextDecoder().decode(decrypted));

                const normalizedSeed = CryptoEngine.normalizeSeed(data && data.seed);
                if (!/^[0-9a-f]{64}$/.test(normalizedSeed)) {
                    throw new Error('Backup contains an invalid master seed');
                }

                await this.restoreBackupNotes(data.notes);
                this.state.masterSeed = normalizedSeed;
                this.syncProfileDropdown(data.context || 'personal');
                await this.setupDashboard();
                this.showView('dashboard');
                this.startSessionTimer();
                this.notify('Backup restored successfully', 'success');
                return;
            }

            // Legacy backup path (no EVB2 magic): requires an active vault
            if (!this.state.masterSeed) {
                this.notify('Legacy backups require an active vault. Unlock or import your seed first.', 'error');
                return;
            }

            this.notify('Importing legacy backup...', 'info');
            const key = await CryptoEngine.deriveKey(this.state.masterSeed, 'backup-vault');
            const decrypted = await CryptoEngine.decrypt(bytes, key);
            const data = JSON.parse(new TextDecoder().decode(decrypted));

            let restoredSeed = this.state.masterSeed;
            if (data && typeof data.seed === 'string' && data.seed.trim()) {
                const normalizedSeed = CryptoEngine.normalizeSeed(data.seed);
                if (!/^[0-9a-f]{64}$/.test(normalizedSeed)) {
                    throw new Error('Legacy backup contains an invalid master seed');
                }
                restoredSeed = normalizedSeed;
            }

            await this.restoreBackupNotes(data && data.notes);
            this.state.masterSeed = restoredSeed;
            this.syncProfileDropdown((data && data.context) || 'personal');
            await this.setupDashboard();
            this.showView('dashboard');
            this.startSessionTimer();
            this.notify('Backup restored successfully', 'success');
        } catch (e) {
            this.notify('Backup restoration failed. Incorrect passphrase/seed or corrupted file.', 'error');
        }
    },

    // --- Camera & QR Scanner ---
    async initQRScannerAvailability() {
        if (!('BarcodeDetector' in window)) return;
        try {
            if (typeof window.BarcodeDetector.getSupportedFormats === 'function') {
                const formats = await window.BarcodeDetector.getSupportedFormats();
                if (Array.isArray(formats) && !formats.includes('qr_code')) {
                    return;
                }
            }
            document.querySelectorAll('.btn-scan-qr').forEach(btn => btn.classList.remove('hidden'));
        } catch (e) {
            // Keep Scan QR hidden if BarcodeDetector is unsupported
        }
    },

    async openCamera() {
        const modal = document.getElementById('camera-modal');
        const video = document.getElementById('camera-video');
        const shutter = document.getElementById('btn-camera-shutter');
        const scanHint = document.getElementById('camera-scan-hint');
        shutter.classList.remove('hidden');
        scanHint.classList.add('hidden');

        try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
            this.state.cameraStream = stream;
            video.srcObject = stream;
            modal.classList.add('active');

            shutter.onclick = async () => {
                if (!video.videoWidth || !video.videoHeight) {
                    this.notify('Camera is not ready yet. Wait a moment and try again.', 'error');
                    return;
                }
                const canvas = document.createElement('canvas');
                canvas.width = video.videoWidth;
                canvas.height = video.videoHeight;
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    canvas.width = 0;
                    canvas.height = 0;
                    this.notify('Failed to capture image from camera.', 'error');
                    return;
                }
                ctx.drawImage(video, 0, 0);
                const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg'));
                canvas.width = 0;
                canvas.height = 0;
                if (!blob) {
                    this.notify('Failed to capture image from camera. Please try again.', 'error');
                    return;
                }
                const file = new File([blob], 'capture.jpg', { type: 'image/jpeg' });
                this.handleFiles([file]);
                this.closeCamera();
            };

            document.getElementById('btn-camera-close').onclick = () => this.closeCamera();
        } catch (e) {
            this.notify('Camera access denied', 'error');
        }
    },

    async openQRScanner(inputEl, msgEl) {
        if (!('BarcodeDetector' in window)) {
            return this.notify('QR scanning is not supported in this browser.', 'error');
        }
        const modal = document.getElementById('camera-modal');
        const video = document.getElementById('camera-video');
        const shutter = document.getElementById('btn-camera-shutter');
        const scanHint = document.getElementById('camera-scan-hint');
        shutter.classList.add('hidden');
        scanHint.classList.remove('hidden');

        try {
            const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
            const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
            this.state.cameraStream = stream;
            this.state.qrScanActive = true;
            video.srcObject = stream;
            modal.classList.add('active');

            document.getElementById('btn-camera-close').onclick = () => this.closeCamera();

            const scanLoop = async () => {
                if (!this.state.qrScanActive) return;
                if (video.readyState >= 2 && video.videoWidth > 0) {
                    try {
                        const codes = await detector.detect(video);
                        if (codes && codes.length > 0 && codes[0].rawValue) {
                            const scanned = codes[0].rawValue.trim();
                            this.closeCamera();
                            inputEl.value = scanned;
                            await this.validateImportSeed(scanned, msgEl);
                            this.notify('QR code scanned', 'success');
                            return;
                        }
                    } catch (err) {
                        // Continue scanning on transient frame errors
                    }
                }
                if (this.state.qrScanActive) {
                    this.state.qrScanTimer = setTimeout(scanLoop, 200);
                }
            };

            this.state.qrScanTimer = setTimeout(scanLoop, 250);
        } catch (e) {
            this.closeCamera();
            this.notify('Camera access denied or QR scanner unavailable', 'error');
        }
    },

    closeCamera() {
        this.state.qrScanActive = false;
        if (this.state.qrScanTimer) {
            clearTimeout(this.state.qrScanTimer);
            this.state.qrScanTimer = null;
        }
        if (this.state.cameraStream) {
            this.state.cameraStream.getTracks().forEach(t => t.stop());
            this.state.cameraStream = null;
        }
        const video = document.getElementById('camera-video');
        if (video) video.srcObject = null;
        document.getElementById('btn-camera-shutter').classList.remove('hidden');
        document.getElementById('camera-scan-hint').classList.add('hidden');
        document.getElementById('camera-modal').classList.remove('active');
    },

    // --- UI Helpers ---
    showView(viewId) {
        this.state.activeView = viewId;
        document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
        document.getElementById('view-' + viewId).classList.add('active');
        if (viewId !== 'dashboard') {
            this.stopSessionTimer();
        }
    },

    switchTab(tabId) {
        this.state.activeTab = tabId;
        document.querySelectorAll('.tab-nav .tab-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.tab === tabId));
        document.querySelectorAll('.tab-pane').forEach(pane => pane.classList.toggle('active', pane.id === 'tab-' + tabId));
    },

    updateProgress(val) {
        document.getElementById('progress-fill').style.width = val + '%';
    },

    downloadBlob(blob, filename) {
        const url = this.trackObjectUrl(URL.createObjectURL(blob));
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => this.revokeObjectUrl(url), 10000);
    },

    copyToClipboard(text, btn) {
        if (this.state.isSecureMode) {
            this.notify('Copying disabled in Secure Mode', 'error');
            return;
        }

        const onSuccess = () => {
            const originalText = btn.textContent;
            btn.textContent = 'Copied ✓';
            btn.classList.add('success');
            setTimeout(() => {
                btn.textContent = originalText;
                btn.classList.remove('success');
            }, 2000);
        };

        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(onSuccess).catch(() => {
                this.fallbackCopy(text, onSuccess);
            });
        } else {
            this.fallbackCopy(text, onSuccess);
        }
    },

    fallbackCopy(text, callback) {
        try {
            const textArea = document.createElement("textarea");
            textArea.value = text;
            textArea.style.position = "fixed";
            textArea.style.left = "-9999px";
            textArea.style.top = "0";
            document.body.appendChild(textArea);
            textArea.focus();
            textArea.select();
            const successful = document.execCommand('copy');
            document.body.removeChild(textArea);
            if (successful) callback();
            else this.notify('Copy failed. Please copy manually.', 'error');
        } catch (err) {
            this.notify('Copy failed. Please copy manually.', 'error');
        }
    },

    checkPWA() {
        if (window.matchMedia('(display-mode: standalone)').matches) {
            console.log('Running as PWA');
        }
    }
};

window.onload = () => App.init();
