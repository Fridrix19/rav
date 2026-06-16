/**
 * Fullscreen gallery: arrows, thumbnail strip, keyboard, swipe.
 * @global MediaGallery
 */
(function (window, document) {
  'use strict';

  /* Повторное подключение тега (например, профиль + layout) не должно дублировать оверлей */
  if (window.MediaGallery && typeof window.MediaGallery.open === 'function') {
    return;
  }

  var overlay = null;
  var items = [];
  var index = 0;
  var touchStartX = 0;
  var thumbsBound = false;
  var zoomLevel = 1;
  var pinchStartDist = 0;
  var pinchStartZoom = 1;
  var ZOOM_MIN = 0.5;
  var ZOOM_MAX = 4;
  var ZOOM_STEP = 0.25;
  var pinchGestureActive = false;
  var allowSwipe = false;
  var panX = 0;
  var panY = 0;
  var dragPanActive = false;
  var dragLastX = 0;
  var dragLastY = 0;
  var touchLastX = 0;
  var touchLastY = 0;
  var touchPanMoved = false;

  var SVG_PREV =
    '<svg class="media-gallery__chev" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false"><path fill="currentColor" d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12l4.58-4.59z"/></svg>';
  var SVG_NEXT =
    '<svg class="media-gallery__chev" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false"><path fill="currentColor" d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6-6-6z"/></svg>';

  function el(tag, className, html) {
    var n = document.createElement(tag);
    if (className) n.className = className;
    if (html != null) n.innerHTML = html;
    return n;
  }

  function touchDistance(a, b) {
    var dx = a.clientX - b.clientX;
    var dy = a.clientY - b.clientY;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function applyZoom() {
    if (!overlay) return;
    var wrap = overlay.querySelector('.media-gallery__media-wrap');
    if (!wrap) return;
    var target = wrap.querySelector('img.media-gallery__zoom-target') || wrap.querySelector('img');
    if (!target || target.tagName !== 'IMG') return;
    zoomLevel = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, zoomLevel));
    if (zoomLevel <= 1.001) {
      panX = 0;
      panY = 0;
    }
    target.style.transformOrigin = 'center center';
    target.style.transform = 'translate(' + panX + 'px,' + panY + 'px) scale(' + zoomLevel + ')';
    var resetBtn = overlay.querySelector('.media-gallery__zoom-reset');
    if (resetBtn) {
      resetBtn.textContent = Math.round(zoomLevel * 100) + '%';
    }
    var z = zoomLevel > 1.001;
    overlay.classList.toggle('is-image-pannable', z);
    target.style.cursor = z ? (dragPanActive ? 'grabbing' : 'grab') : '';
  }

  function setZoom(next) {
    zoomLevel = next;
    applyZoom();
  }

  function resetZoomLevel() {
    zoomLevel = 1;
    panX = 0;
    panY = 0;
    applyZoom();
  }

  function ensureOverlay() {
    if (overlay) return overlay;
    overlay = el('div', 'media-gallery');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.innerHTML =
      '<div class="media-gallery__shell">' +
      '<button type="button" class="media-gallery__close" aria-label="Закрыть"><span aria-hidden="true">&times;</span></button>' +
      '<div class="media-gallery__counter" aria-live="polite"></div>' +
      '<div class="media-gallery__zoom-bar" aria-label="Масштаб" role="toolbar">' +
      '<button type="button" class="media-gallery__zoom-btn" data-zoom="out" title="Уменьшить" aria-label="Уменьшить">−</button>' +
      '<button type="button" class="media-gallery__zoom-reset" title="Сброс масштаба" aria-label="Сброс масштаба">100%</button>' +
      '<button type="button" class="media-gallery__zoom-btn" data-zoom="in" title="Увеличить" aria-label="Увеличить">+</button>' +
      '</div>' +
      '<div class="media-gallery__main">' +
      '<div class="media-gallery__stage">' +
      '<div class="media-gallery__media-wrap"></div>' +
      '</div>' +
      '<button type="button" class="media-gallery__nav media-gallery__nav--prev" aria-label="Предыдущий слайд">' +
      SVG_PREV +
      '</button>' +
      '<button type="button" class="media-gallery__nav media-gallery__nav--next" aria-label="Следующий слайд">' +
      SVG_NEXT +
      '</button>' +
      '</div>' +
      '<div class="media-gallery__footer">' +
      '<div class="media-gallery__caption"></div>' +
      '<div class="media-gallery__thumbs-scroll">' +
      '<div class="media-gallery__thumbs-track" role="tablist" aria-label="Миниатюры слайдов"></div>' +
      '</div>' +
      '</div>' +
      '</div>';

    document.body.appendChild(overlay);

    var shell = overlay.querySelector('.media-gallery__shell');
    shell.querySelector('.media-gallery__close').addEventListener('click', function (e) {
      e.stopPropagation();
      close();
    });
    shell.querySelector('.media-gallery__nav--prev').addEventListener('click', function (e) {
      e.stopPropagation();
      prev();
    });
    shell.querySelector('.media-gallery__nav--next').addEventListener('click', function (e) {
      e.stopPropagation();
      next();
    });

    var zoomBar = shell.querySelector('.media-gallery__zoom-bar');
    zoomBar.addEventListener('click', function (e) {
      var btn = e.target.closest('.media-gallery__zoom-btn, .media-gallery__zoom-reset');
      if (!btn || !zoomBar.contains(btn)) return;
      e.stopPropagation();
      if (btn.classList.contains('media-gallery__zoom-reset')) {
        resetZoomLevel();
        return;
      }
      var dir = btn.getAttribute('data-zoom');
      if (dir === 'in') setZoom(zoomLevel + ZOOM_STEP);
      else if (dir === 'out') setZoom(zoomLevel - ZOOM_STEP);
    });

    if (!thumbsBound) {
      thumbsBound = true;
      overlay.addEventListener('click', function (e) {
        var t = e.target.closest('.media-gallery__thumb');
        if (!t || !overlay.contains(t)) return;
        e.stopPropagation();
        var i = parseInt(t.getAttribute('data-index'), 10);
        if (isNaN(i) || i < 0 || i >= items.length) return;
        index = i;
        render();
      });
    }

    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) close();
    });
    shell.addEventListener('click', function (e) {
      if (e.target === shell) close();
    });

    var stage = shell.querySelector('.media-gallery__stage');
    stage.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      if (zoomLevel <= 1.001) return;
      var cur = items[index];
      if (!cur || cur.type !== 'image') return;
      if (e.target.closest('.media-gallery__nav')) return;
      if (e.target.closest('.media-gallery__zoom-bar')) return;
      if (e.target.closest('.media-gallery__thumbs-scroll')) return;
      if (e.target.closest('.media-gallery__footer')) return;
      dragPanActive = true;
      dragLastX = e.clientX;
      dragLastY = e.clientY;
      e.preventDefault();
      applyZoom();
    });
    document.addEventListener('mousemove', function (e) {
      if (!dragPanActive || !overlay || !overlay.classList.contains('is-open')) return;
      panX += e.clientX - dragLastX;
      panY += e.clientY - dragLastY;
      dragLastX = e.clientX;
      dragLastY = e.clientY;
      applyZoom();
    });
    document.addEventListener('mouseup', function () {
      if (dragPanActive) {
        dragPanActive = false;
        applyZoom();
      }
    });

    overlay.addEventListener(
      'wheel',
      function (e) {
        if (e.ctrlKey || e.metaKey) return;
        var cur = items[index];
        if (cur && cur.type === 'image' && zoomLevel > 1.001) return;
        if (!items.length || items.length < 2) return;
        if (e.target.closest('.media-gallery__thumbs-scroll')) return;
        if (Math.abs(e.deltaY) < 8 && Math.abs(e.deltaX) < 8) return;
        var delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (Math.abs(delta) < 12) return;
        e.preventDefault();
        if (delta > 0) next();
        else prev();
      },
      { passive: false }
    );

    overlay.addEventListener(
      'touchstart',
      function (e) {
        if (e.target.closest('.media-gallery__thumbs-scroll')) return;
        if (e.target.closest('.media-gallery__zoom-bar')) return;
        if (e.touches.length === 2) {
          pinchStartDist = touchDistance(e.touches[0], e.touches[1]);
          pinchStartZoom = zoomLevel;
          pinchGestureActive = true;
          allowSwipe = false;
        } else if (e.touches.length === 1) {
          touchStartX = e.touches[0].clientX;
          touchLastX = e.touches[0].clientX;
          touchLastY = e.touches[0].clientY;
          touchPanMoved = false;
          allowSwipe = zoomLevel <= 1.001;
        }
      },
      { passive: true }
    );

    overlay.addEventListener(
      'touchmove',
      function (e) {
        if (e.target.closest('.media-gallery__thumbs-scroll')) return;
        if (e.touches.length === 1) {
          var cur0 = items[index];
          if (cur0 && cur0.type === 'image' && zoomLevel > 1.001) {
            var t0 = e.touches[0];
            panX += t0.clientX - touchLastX;
            panY += t0.clientY - touchLastY;
            touchLastX = t0.clientX;
            touchLastY = t0.clientY;
            touchPanMoved = true;
            e.preventDefault();
            applyZoom();
            return;
          }
        }
        if (e.touches.length !== 2) return;
        var cur = items[index];
        if (!cur || cur.type !== 'image') return;
        var d = touchDistance(e.touches[0], e.touches[1]);
        if (pinchStartDist <= 0) return;
        e.preventDefault();
        var ratio = d / pinchStartDist;
        zoomLevel = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, pinchStartZoom * ratio));
        applyZoom();
      },
      { passive: false }
    );

    overlay.addEventListener('touchend', function (e) {
      if (e.target.closest('.media-gallery__thumbs-scroll')) return;
      if (e.touches.length > 0) return;
      if (!e.changedTouches || !e.changedTouches.length) return;
      if (pinchGestureActive) {
        pinchGestureActive = false;
        pinchStartDist = 0;
        return;
      }
      if (touchPanMoved) {
        touchPanMoved = false;
        return;
      }
      if (!allowSwipe) return;
      allowSwipe = false;
      var dx = e.changedTouches[0].clientX - touchStartX;
      if (Math.abs(dx) > 50) {
        if (dx > 0) prev();
        else next();
      }
    });

    return overlay;
  }

  function renderThumbs() {
    var root = ensureOverlay();
    var track = root.querySelector('.media-gallery__thumbs-track');
    var footer = root.querySelector('.media-gallery__footer');
    if (!track || !footer) return;
    track.innerHTML = '';
    if (items.length < 1) {
      footer.hidden = true;
      return;
    }
    footer.hidden = false;

    for (var i = 0; i < items.length; i++) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'media-gallery__thumb' + (i === index ? ' is-active' : '');
      btn.setAttribute('data-index', String(i));
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', i === index ? 'true' : 'false');
      btn.setAttribute(
        'aria-label',
        'Слайд ' + (i + 1) + ' из ' + items.length + (items[i].title ? ': ' + items[i].title : '')
      );

      if (items[i].type === 'image') {
        var im = document.createElement('img');
        im.src = items[i].src;
        im.alt = '';
        im.draggable = false;
        im.loading = 'lazy';
        btn.appendChild(im);
      } else {
        var poster = el('div', 'media-gallery__thumb-poster');
        poster.innerHTML =
          '<svg class="media-gallery__thumb-play-svg" viewBox="0 0 24 24" width="32" height="32" aria-hidden="true" focusable="false"><path fill="rgba(255,255,255,0.95)" d="M8 5v14l11-7z"/></svg>' +
          '<span class="media-gallery__thumb-vid-label">Видео</span>';
        btn.appendChild(poster);
      }
      track.appendChild(btn);
    }

    requestAnimationFrame(function () {
      var active = track.querySelector('.media-gallery__thumb.is-active');
      if (active && active.scrollIntoView) {
        active.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
      }
    });
  }

  function render() {
    var root = ensureOverlay();
    var wrap = root.querySelector('.media-gallery__media-wrap');
    var cap = root.querySelector('.media-gallery__caption');
    var ctr = root.querySelector('.media-gallery__counter');
    var zoomBar = root.querySelector('.media-gallery__zoom-bar');
    wrap.innerHTML = '';
    zoomLevel = 1;
    panX = 0;
    panY = 0;
    pinchStartDist = 0;

    if (!items.length) {
      close();
      return;
    }

    var cur = items[index];
    if (!cur) return;

    if (items.length > 1) root.classList.add('has-multiple');
    else root.classList.remove('has-multiple');

    renderThumbs();

    ctr.textContent = items.length > 1 ? index + 1 + ' / ' + items.length : '';
    cap.textContent = cur.title || '';
    cap.hidden = !cur.title;

    if (zoomBar) {
      zoomBar.hidden = cur.type !== 'image';
    }

    if (cur.type === 'video') {
      var v = document.createElement('video');
      v.setAttribute('controls', '');
      v.setAttribute('playsinline', '');
      v.setAttribute('preload', 'metadata');
      v.src = cur.src;
      v.addEventListener('click', function (e) {
        e.stopPropagation();
      });
      wrap.appendChild(v);
      try {
        v.play();
      } catch (err) {}
    } else {
      var img = document.createElement('img');
      img.src = cur.src;
      img.alt = cur.title || '';
      img.className = 'media-gallery__zoom-target';
      img.setAttribute('draggable', 'false');
      wrap.appendChild(img);
      applyZoom();
    }

    wrap.style.opacity = '0';
    wrap.style.transition = 'none';
    requestAnimationFrame(function () {
      wrap.style.transition = 'opacity 0.2s ease';
      wrap.style.opacity = '1';
    });
  }

  function prev() {
    if (items.length < 2) return;
    index = (index - 1 + items.length) % items.length;
    render();
  }

  function next() {
    if (items.length < 2) return;
    index = (index + 1) % items.length;
    render();
  }

  function onKey(e) {
    if (e.key === 'Escape') close();
    var cur = items[index];
    if (
      zoomLevel > 1.001 &&
      cur &&
      cur.type === 'image' &&
      (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
    ) {
      return;
    }
    if (e.key === 'ArrowLeft') prev();
    if (e.key === 'ArrowRight') next();
  }

  function onWheelZoom(e) {
    if (!overlay || !overlay.classList.contains('is-open')) return;
    var cur = items[index];
    if (!cur || cur.type !== 'image') return;
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    var delta = e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP;
    setZoom(zoomLevel + delta);
  }

  function open(newItems, startIndex) {
    if (!newItems || !newItems.length) return;
    items = newItems.map(function (it) {
      return {
        type: it.type === 'video' ? 'video' : 'image',
        src: it.src,
        title: it.title || '',
      };
    });
    index = Math.max(0, Math.min(startIndex || 0, items.length - 1));
    var el = ensureOverlay();
    /* В конец body — поверх модалок при равном z-index и корректный stacking */
    if (el.parentNode) {
      el.parentNode.removeChild(el);
    }
    document.body.appendChild(el);
    el.classList.add('is-open');
    document.body.classList.add('media-gallery-open');
    document.addEventListener('keydown', onKey);
    document.addEventListener('wheel', onWheelZoom, { passive: false });
    render();
  }

  function close() {
    if (!overlay) return;
    var wrap = overlay.querySelector('.media-gallery__media-wrap');
    var v = wrap && wrap.querySelector('video');
    if (v) {
      try {
        v.pause();
      } catch (err) {}
    }
    overlay.classList.remove('is-open');
    document.body.classList.remove('media-gallery-open');
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('wheel', onWheelZoom);
    zoomLevel = 1;
    panX = 0;
    panY = 0;
    pinchGestureActive = false;
    allowSwipe = false;
    pinchStartDist = 0;
    dragPanActive = false;
    if (overlay) overlay.classList.remove('is-image-pannable');
    if (wrap) wrap.innerHTML = '';
  }

  var imageExt = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'svg', 'webp'];
  var videoExt = ['mp4', 'webm', 'mov', 'ogv'];

  function extFromUrl(url) {
    try {
      var clean = url.split('?')[0];
      return (clean.split('.').pop() || '').toLowerCase();
    } catch (e) {
      return '';
    }
  }

  function initJobFileList(container) {
    var root = typeof container === 'string' ? document.querySelector(container) : container;
    if (!root) return;

    var mediaItems = [];
    root.querySelectorAll('.file-item').forEach(function (item) {
      var url = item.getAttribute('data-url') || '';
      var name = item.getAttribute('data-name') || '';
      var ext = (item.getAttribute('data-ext') || '').toLowerCase();
      if (!ext) ext = extFromUrl(url);
      var isImg = imageExt.indexOf(ext) !== -1;
      var isVid = videoExt.indexOf(ext) !== -1;

      if (isImg) {
        var gi = mediaItems.length;
        mediaItems.push({ type: 'image', src: url, title: name });
        item.innerHTML = '';
        var b = el('button', 'mg-thumb mg-thumb--img');
        b.setAttribute('type', 'button');
        b.setAttribute('data-mg-index', String(gi));
        var img = document.createElement('img');
        img.src = url;
        img.alt = name;
        b.appendChild(img);
        item.appendChild(b);
        var dl = el('a', '', 'Скачать');
        dl.href = url;
        dl.setAttribute('download', name);
        dl.style.cssText = 'display:inline-block;margin-top:6px;font-size:13px;color:#1976d2;';
        item.appendChild(dl);
      } else if (isVid) {
        var gi2 = mediaItems.length;
        mediaItems.push({ type: 'video', src: url, title: name });
        item.innerHTML = '';
        var b2 = el('button', 'mg-thumb mg-thumb--vid');
        b2.setAttribute('type', 'button');
        b2.setAttribute('data-mg-index', String(gi2));
        item.appendChild(b2);
        var dl2 = el('a', '', 'Скачать');
        dl2.href = url;
        dl2.setAttribute('download', name);
        dl2.style.cssText = 'display:inline-block;margin-top:6px;font-size:13px;color:#1976d2;';
        item.appendChild(dl2);
      } else {
        item.innerHTML = '';
        var a = el('a', 'mg-thumb--doc', '');
        a.href = url;
        a.setAttribute('download', name);
        a.innerHTML = '<i class="las la-file"></i> ' + (name || 'Файл');
        item.appendChild(a);
      }
    });

    root.addEventListener('click', function (e) {
      var btn = e.target.closest('.mg-thumb');
      if (!btn || !root.contains(btn)) return;
      var idx = parseInt(btn.getAttribute('data-mg-index'), 10);
      if (isNaN(idx)) return;
      e.preventDefault();
      open(mediaItems, idx);
    });
  }

  function bindProfileAvatar(imgEl) {
    if (!imgEl || imgEl.getAttribute('data-mg-bound')) return;
    imgEl.setAttribute('data-mg-bound', '1');
    var src = imgEl.getAttribute('data-full-src') || imgEl.getAttribute('src');
    if (!src) return;
    var wrap = imgEl.closest('.executor-profile-card__avatar') || imgEl.parentElement;
    if (!wrap) return;
    if (wrap.getAttribute('data-mg-avatar-bound')) return;
    wrap.setAttribute('data-mg-avatar-bound', '1');
    wrap.style.cursor = 'zoom-in';
    wrap.addEventListener('click', function (e) {
      if (e.target.closest('a')) return;
      e.preventDefault();
      open([{ type: 'image', src: src, title: '' }], 0);
    });
  }

  window.MediaGallery = {
    open: open,
    close: close,
    initJobFileList: initJobFileList,
    bindProfileAvatar: bindProfileAvatar,
  };
})(window, document);
