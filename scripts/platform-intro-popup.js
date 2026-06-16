/**
 * Онбординг: объяснение работы платформы для гостей (один раз до закрытия).
 */
(function () {
    'use strict';

    const STORAGE_KEY = 'wedo_platform_intro_dismissed';

    const getLoginPopup = () => document.getElementById('popup');

    const isLoginOpen = () => {
        const el = getLoginPopup();
        return !!(el && el.classList.contains('active'));
    };

    const getVideoOverlay = () => document.getElementById('platformIntroVideoOverlay');
    const getVideoMain = () => document.getElementById('platformIntroVideoMain');
    const getVideoStage = () => document.getElementById('platformIntroVideoStage');
    const getPlayerRoot = () => document.getElementById('platformIntroPlayer');

    const getInlineVideoFrame = (root) => root?.querySelector('.platform-intro-popup__video-frame--inline');

    function formatTime(s) {
        if (!isFinite(s) || s < 0) return '0:00';
        const m = Math.floor(s / 60);
        const sec = Math.floor(s % 60);
        return m + ':' + (sec < 10 ? '0' : '') + sec;
    }

    function initPlatformIntroPlayer() {
        const video = getVideoMain();
        const btnPlay = document.getElementById('platformIntroBtnPlayPause');
        const seek = document.getElementById('platformIntroSeek');
        if (!video || !btnPlay || !seek) return;

        video.muted = true;

        const glyphPlay = btnPlay.querySelector('.platform-intro-player__glyph--play');
        const glyphPause = btnPlay.querySelector('.platform-intro-player__glyph--pause');

        let seekDragging = false;

        function syncPlayPauseUi() {
            const paused = video.paused;
            if (glyphPlay) glyphPlay.hidden = !paused;
            if (glyphPause) glyphPause.hidden = paused;
            btnPlay.setAttribute('aria-pressed', paused ? 'false' : 'true');
            btnPlay.setAttribute('aria-label', paused ? 'Воспроизвести' : 'Пауза');
        }

        function syncSeekProgress() {
            const d = video.duration;
            if (!seekDragging && isFinite(d) && d > 0) {
                seek.value = String(Math.min(1000, Math.max(0, (video.currentTime / d) * 1000)));
            }
            const cur = formatTime(video.currentTime);
            const dur = formatTime(isFinite(d) ? d : 0);
            seek.setAttribute('aria-valuetext', cur + ' / ' + dur);
        }

        btnPlay.addEventListener('click', (e) => {
            e.stopPropagation();
            if (!video.paused) {
                video.pause();
                return;
            }
            if (video.ended || (isFinite(video.duration) && video.duration > 0 && video.currentTime >= video.duration - 0.25)) {
                video.currentTime = 0;
            }
            video.play().catch(() => {});
        });

        seek.addEventListener('pointerdown', () => {
            seekDragging = true;
        });
        seek.addEventListener('pointerup', () => {
            seekDragging = false;
            syncSeekProgress();
        });
        seek.addEventListener('pointercancel', () => {
            seekDragging = false;
            syncSeekProgress();
        });
        seek.addEventListener('input', () => {
            const d = video.duration;
            if (!isFinite(d) || d <= 0) return;
            video.currentTime = (parseFloat(seek.value, 10) / 1000) * d;
            syncSeekProgress();
        });

        video.addEventListener('play', syncPlayPauseUi);
        video.addEventListener('pause', syncPlayPauseUi);
        video.addEventListener('ended', () => {
            syncPlayPauseUi();
            syncSeekProgress();
        });
        video.addEventListener('timeupdate', syncSeekProgress);
        video.addEventListener('loadedmetadata', syncSeekProgress);
        video.addEventListener('durationchange', syncSeekProgress);

        syncPlayPauseUi();
        syncSeekProgress();
    }

    const closeVideoOverlay = () => {
        const overlay = getVideoOverlay();
        const player = getPlayerRoot();
        const stage = getVideoStage();
        if (!overlay?.classList.contains('active')) return;

        const video = getVideoMain();
        if (video) {
            video.pause();
        }

        const root = document.getElementById('platformIntroPopup');
        const slot = root ? getInlineVideoFrame(root) : null;
        if (player && slot && stage && player.parentElement === stage) {
            slot.appendChild(player);
        }

        overlay.classList.remove('active');
        overlay.setAttribute('aria-hidden', 'true');
    };

    const openVideoOverlay = (root) => {
        const overlay = getVideoOverlay();
        const player = getPlayerRoot();
        const stage = getVideoStage();
        const slot = getInlineVideoFrame(root);
        if (!overlay || !player || !stage || !slot) return;

        if (player.parentElement !== stage) {
            stage.appendChild(player);
        }

        overlay.classList.add('active');
        overlay.setAttribute('aria-hidden', 'false');

        window.requestAnimationFrame(() => {
            const video = getVideoMain();
            if (!video) return;
            if (video.ended) {
                video.currentTime = 0;
            }
            video.muted = true;
            const p = video.play();
            if (p && typeof p.catch === 'function') {
                p.catch(() => {});
            }
        });
    };

    /**
     * @param {boolean} restoreScroll если false — не трогаем overflow (когда открыт попап входа)
     */
    const closeIntro = (restoreScroll) => {
        const root = document.getElementById('platformIntroPopup');
        if (!root) return;

        closeVideoOverlay();

        const video = getVideoMain();
        if (video) {
            video.pause();
        }

        root.classList.remove('active');
        root.setAttribute('aria-hidden', 'true');

        if (restoreScroll !== false && !isLoginOpen()) {
            document.body.style.overflow = '';
        }
    };

    const persistDismiss = () => {
        try {
            localStorage.setItem(STORAGE_KEY, '1');
        } catch {
            /* ignore */
        }
    };

    const shouldSkip = () => {
        try {
            return localStorage.getItem(STORAGE_KEY) === '1';
        } catch {
            return false;
        }
    };

    const openIntro = () => {
        const root = document.getElementById('platformIntroPopup');
        if (!root) return;

        root.classList.add('active');
        root.setAttribute('aria-hidden', 'false');
        document.body.style.overflow = 'hidden';

        window.requestAnimationFrame(() => {
            const video = getVideoMain();
            if (!video) return;
            if (!window.matchMedia('(min-width: 768px)').matches) return;

            video.muted = true;
            const p = video.play();
            if (p && typeof p.catch === 'function') {
                p.catch(() => {});
            }
        });
    };

    document.addEventListener('DOMContentLoaded', () => {
        const root = document.getElementById('platformIntroPopup');
        if (!root) return;

        initPlatformIntroPlayer();

        if (shouldSkip()) return;

        window.requestAnimationFrame(() => {
            window.setTimeout(openIntro, 350);
        });

        const ok = document.getElementById('platformIntroOk');
        const closeBtn = document.getElementById('platformIntroClose');
        const overlay = root.querySelector('.popup__overlay');
        const videoOpen = document.getElementById('platformIntroVideoOpen');
        const videoOverlay = getVideoOverlay();
        const videoOverlayClose = document.getElementById('platformIntroVideoOverlayClose');
        const videoBackdrop = videoOverlay?.querySelector('.platform-intro-video-overlay__backdrop');

        const onDismiss = () => {
            persistDismiss();
            closeIntro(true);
        };

        ok?.addEventListener('click', onDismiss);
        closeBtn?.addEventListener('click', onDismiss);
        overlay?.addEventListener('click', onDismiss);

        videoOpen?.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            openVideoOverlay(root);
        });

        videoOverlayClose?.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            closeVideoOverlay();
        });

        videoBackdrop?.addEventListener('click', () => {
            closeVideoOverlay();
        });

        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;

            const vo = getVideoOverlay();
            if (vo?.classList.contains('active')) {
                e.preventDefault();
                closeVideoOverlay();
                return;
            }

            if (root.classList.contains('active')) {
                onDismiss();
            }
        });

        document.addEventListener(
            'click',
            (e) => {
                if (!e.target.closest('.open-popup-btn')) return;
                if (!root.classList.contains('active')) return;
                persistDismiss();
                closeIntro(false);
            },
            true
        );
    });
})();
