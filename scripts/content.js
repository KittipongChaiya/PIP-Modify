/**
 * Mini Picture-in-Picture Extension
 * Content Script (content.js)
 * 
 * ทำหน้าที่ตรวจจับและควบคุมวิดีโอบนหน้าเว็บ
 * รองรับทั้งโหมด In-Tab Floating Widget (ย่อได้อิสระถึง 50x50px)
 * และโหมด External Window (Smart Dual Engine: Document PiP + Standard Video PiP Fallback)
 */

(function () {
  // ป้องกันการโหลดซ้ำซ้อนในหน้านั้นๆ
  if (window.__MiniPipLoaded) return;
  window.__MiniPipLoaded = true;

  /**
   * ค้นหา <video> ทั้งหมดแบบเจาะลึก ครอบคลุมทั้ง Light DOM, Shadow DOM และ nested iframes
   * @param {Document|ShadowRoot|Element} root
   * @returns {HTMLVideoElement[]}
   */
  function queryAllVideosDeep(root) {
    const results = [];
    const visitedNodes = new Set();

    const traverse = (node) => {
      if (!node || visitedNodes.has(node)) return;
      visitedNodes.add(node);

      if (node.tagName === 'VIDEO') {
        // ปลดล็อกการป้องกัน PiP ที่เว็บไซต์อาจตั้งค่าไว้
        try {
          if (node.hasAttribute('disablepictureinpicture')) {
            node.removeAttribute('disablepictureinpicture');
          }
          if (node.disablePictureInPicture) {
            node.disablePictureInPicture = false;
          }
        } catch (e) {}
        results.push(node);
      }

      // ตรวจสอบลูกๆ ใน Element
      if (node.children) {
        for (let i = 0; i < node.children.length; i++) {
          traverse(node.children[i]);
        }
      }

      // เจาะลงไปใน Shadow DOM หากมี
      if (node.shadowRoot) {
        traverse(node.shadowRoot);
      }

      // เจาะลงไปใน Slot Assigned Nodes หากมี
      if (node.tagName === 'SLOT' && typeof node.assignedNodes === 'function') {
        const assigned = node.assignedNodes({ flatten: true });
        assigned.forEach((assignedNode) => traverse(assignedNode));
      }
    };

    try {
      traverse(root || document);
    } catch (e) {
      console.warn("Mini PiP deep query error:", e);
    }

    return results;
  }

  /**
   * คลาสจัดการ Dragging (การลากย้ายหน้าต่าง)
   */
  class DragHelper {
    constructor(handle, target) {
      this.handle = handle;
      this.target = target;
      this.isDragging = false;
      this.startX = 0;
      this.startY = 0;
      this.startLeft = 0;
      this.startTop = 0;

      this.onMouseDown = this.onMouseDown.bind(this);
      this.onMouseMove = this.onMouseMove.bind(this);
      this.onMouseUp = this.onMouseUp.bind(this);

      this.handle.addEventListener('mousedown', this.onMouseDown);
    }

    onMouseDown(e) {
      if (e.button !== 0) return;
      if (e.target.closest('button') || e.target.closest('input')) return;

      this.isDragging = true;
      this.startX = e.clientX;
      this.startY = e.clientY;

      const rect = this.target.getBoundingClientRect();
      this.startLeft = rect.left;
      this.startTop = rect.top;

      this.target.style.left = `${this.startLeft}px`;
      this.target.style.top = `${this.startTop}px`;
      this.target.style.bottom = 'auto';
      this.target.style.right = 'auto';

      document.addEventListener('mousemove', this.onMouseMove);
      document.addEventListener('mouseup', this.onMouseUp);
      e.preventDefault();
    }

    onMouseMove(e) {
      if (!this.isDragging) return;
      const dx = e.clientX - this.startX;
      const dy = e.clientY - this.startY;

      let newLeft = this.startLeft + dx;
      let newTop = this.startTop + dy;

      const rect = this.target.getBoundingClientRect();
      const maxLeft = Math.max(0, window.innerWidth - rect.width);
      const maxTop = Math.max(0, window.innerHeight - rect.height);

      newLeft = Math.max(0, Math.min(newLeft, maxLeft));
      newTop = Math.max(0, Math.min(newTop, maxTop));

      this.target.style.left = `${newLeft}px`;
      this.target.style.top = `${newTop}px`;
    }

    onMouseUp() {
      this.isDragging = false;
      document.removeEventListener('mousemove', this.onMouseMove);
      document.removeEventListener('mouseup', this.onMouseUp);
    }

    destroy() {
      this.handle.removeEventListener('mousedown', this.onMouseDown);
      document.removeEventListener('mousemove', this.onMouseMove);
      document.removeEventListener('mouseup', this.onMouseUp);
    }
  }

  /**
   * คลาสจัดการ Resizing 8 ทิศทาง
   */
  class ResizeHelper {
    constructor(handle, target, onResizeCallback) {
      this.handle = handle;
      this.target = target;
      this.onResizeCallback = onResizeCallback;
      this.direction = handle.dataset.direction || 'se';
      this.isResizing = false;
      this.startX = 0;
      this.startY = 0;
      this.startWidth = 0;
      this.startHeight = 0;
      this.startLeft = 0;
      this.startTop = 0;
      this.aspectRatio = 16 / 9;

      this.onMouseDown = this.onMouseDown.bind(this);
      this.onMouseMove = this.onMouseMove.bind(this);
      this.onMouseUp = this.onMouseUp.bind(this);

      this.handle.addEventListener('mousedown', this.onMouseDown);
    }

    onMouseDown(e) {
      if (e.button !== 0) return;
      this.isResizing = true;
      this.startX = e.clientX;
      this.startY = e.clientY;

      const rect = this.target.getBoundingClientRect();
      this.startWidth = rect.width;
      this.startHeight = rect.height;
      this.startLeft = rect.left;
      this.startTop = rect.top;
      this.aspectRatio = (this.startWidth > 0 && this.startHeight > 0) ? (this.startWidth / this.startHeight) : (16 / 9);

      this.target.style.left = `${this.startLeft}px`;
      this.target.style.top = `${this.startTop}px`;
      this.target.style.right = 'auto';
      this.target.style.bottom = 'auto';

      document.addEventListener('mousemove', this.onMouseMove);
      document.addEventListener('mouseup', this.onMouseUp);

      e.preventDefault();
      e.stopPropagation();
    }

    onMouseMove(e) {
      if (!this.isResizing) return;
      const dx = e.clientX - this.startX;
      const dy = e.clientY - this.startY;

      let newWidth = this.startWidth;
      let newHeight = this.startHeight;
      let newLeft = this.startLeft;
      let newTop = this.startTop;

      const dir = this.direction;

      if (dir === 'e') {
        newWidth = this.startWidth + dx;
        newHeight = newWidth / this.aspectRatio;
      } else if (dir === 'w') {
        newWidth = this.startWidth - dx;
        newHeight = newWidth / this.aspectRatio;
        newLeft = this.startLeft + (this.startWidth - newWidth);
      } else if (dir === 's') {
        newHeight = this.startHeight + dy;
        newWidth = newHeight * this.aspectRatio;
      } else if (dir === 'n') {
        newHeight = this.startHeight - dy;
        newWidth = newHeight * this.aspectRatio;
        newTop = this.startTop + (this.startHeight - newHeight);
      } else if (dir === 'se') {
        newWidth = this.startWidth + dx;
        newHeight = newWidth / this.aspectRatio;
      } else if (dir === 'sw') {
        newWidth = this.startWidth - dx;
        newHeight = newWidth / this.aspectRatio;
        newLeft = this.startLeft + (this.startWidth - newWidth);
      } else if (dir === 'ne') {
        newWidth = this.startWidth + dx;
        newHeight = newWidth / this.aspectRatio;
        newTop = this.startTop + (this.startHeight - newHeight);
      } else if (dir === 'nw') {
        newWidth = this.startWidth - dx;
        newHeight = newWidth / this.aspectRatio;
        newLeft = this.startLeft + (this.startWidth - newWidth);
        newTop = this.startTop + (this.startHeight - newHeight);
      }

      const minSize = 50;
      const maxWidth = window.innerWidth * 0.95;
      const maxHeight = window.innerHeight * 0.95;

      let isClamped = false;

      if (newWidth < minSize || newHeight < minSize) {
        if (this.aspectRatio >= 1) {
          newWidth = minSize;
          newHeight = minSize / this.aspectRatio;
        } else {
          newHeight = minSize;
          newWidth = minSize * this.aspectRatio;
        }
        isClamped = true;
      }

      if (newWidth > maxWidth || newHeight > maxHeight) {
        if (this.aspectRatio >= 1) {
          newWidth = maxWidth;
          newHeight = maxWidth / this.aspectRatio;
        } else {
          newHeight = maxHeight;
          newWidth = maxHeight * this.aspectRatio;
        }
        isClamped = true;
      }

      if (isClamped) {
        if (dir === 'w' || dir === 'sw' || dir === 'nw') {
          newLeft = this.startLeft + (this.startWidth - newWidth);
        }
        if (dir === 'n' || dir === 'ne' || dir === 'nw') {
          newTop = this.startTop + (this.startHeight - newHeight);
        }
      }

      if (newLeft < 0) {
        if (dir === 'w' || dir === 'sw' || dir === 'nw') {
          const diff = -newLeft;
          newLeft = 0;
          newWidth -= diff;
          newHeight = newWidth / this.aspectRatio;
          if (dir === 'nw') {
            newTop = this.startTop + (this.startHeight - newHeight);
          }
        }
      }
      if (newTop < 0) {
        if (dir === 'n' || dir === 'ne' || dir === 'nw') {
          const diff = -newTop;
          newTop = 0;
          newHeight -= diff;
          newWidth = newHeight * this.aspectRatio;
          if (dir === 'nw') {
            newLeft = this.startLeft + (this.startWidth - newWidth);
          }
        }
      }

      this.target.style.width = `${Math.round(newWidth)}px`;
      this.target.style.height = `${Math.round(newHeight)}px`;
      this.target.style.left = `${Math.round(newLeft)}px`;
      this.target.style.top = `${Math.round(newTop)}px`;

      if (this.onResizeCallback) {
        this.onResizeCallback(newWidth, newHeight);
      }
    }

    onMouseUp() {
      this.isResizing = false;
      document.removeEventListener('mousemove', this.onMouseMove);
      document.removeEventListener('mouseup', this.onMouseUp);
    }

    destroy() {
      this.handle.removeEventListener('mousedown', this.onMouseDown);
      document.removeEventListener('mousemove', this.onMouseMove);
      document.removeEventListener('mouseup', this.onMouseUp);
    }
  }

  /**
   * ตัวจัดการหลักของ Mini Picture-in-Picture
   */
  class MiniPipManager {
    constructor() {
      this.container = null;
      this.video = null;
      this.placeholderNode = null;
      this.pipWindow = null;
      this.isNativeVideoPipActive = false;
      this.originalStyles = {};
      this.dragHelper = null;
      this.resizeHelpers = [];
      this.savedWidth = 320;
      this.savedHeight = 180;
      this.savedOpacity = 1.0;
      this.savedLeft = null;
      this.savedTop = null;
      this.isDraggingTimeline = false;

      this.close = this.close.bind(this);
      this.openExternalPip = this.openExternalPip.bind(this);
      this.closeExternalPip = this.closeExternalPip.bind(this);
      this.togglePlay = this.togglePlay.bind(this);
      this.toggleMute = this.toggleMute.bind(this);
      this.toggleNativePip = this.toggleNativePip.bind(this);
      this.seekBackward = this.seekBackward.bind(this);
      this.seekForward = this.seekForward.bind(this);
      this.onVideoTimeUpdate = this.onVideoTimeUpdate.bind(this);
      this.onTimelineInput = this.onTimelineInput.bind(this);
      this.onVideoPlayStateChange = this.onVideoPlayStateChange.bind(this);
      this.onVideoVolumeChange = this.onVideoVolumeChange.bind(this);
      this.onNativePipLeave = this.onNativePipLeave.bind(this);

      // ดักฟังการออกจาก Native PiP ของเบราว์เซอร์
      document.addEventListener('leavepictureinpicture', this.onNativePipLeave, true);
    }

    /**
     * ค้นหาและให้คะแนนวิดีโอเป้าหมายที่ดีที่สุด
     * @returns {HTMLVideoElement|null}
     */
    findTargetVideo() {
      const videos = queryAllVideosDeep(document);
      if (videos.length === 0) return null;

      let bestScore = -1;
      let bestVideo = null;

      videos.forEach((video) => {
        let score = 0;
        const rect = video.getBoundingClientRect();
        const area = rect.width * rect.height;

        // วิดีโอกำลังเล่นอยู่
        if (!video.paused && !video.ended && video.readyState > 0) {
          score += 10000;
        }

        // มีข้อมูลขนาดวิดีโอจริง
        if (video.videoWidth > 0 && video.videoHeight > 0) {
          score += 1000;
        }

        // ความพร้อมของสื่อ (Ready State)
        score += (video.readyState || 0) * 100;

        // พื้นที่การแสดงผลบนหน้าจอ
        score += Math.min(area, 500000) / 1000;

        // ตัดวิดีโอที่เป็น ambient effect (เช่น ขนาดเล็กกว่า 10x10 หรือซ่อนอยู่)
        if (rect.width < 20 || rect.height < 20 || video.style.display === 'none' || video.style.visibility === 'hidden') {
          score -= 5000;
        }

        if (score > bestScore) {
          bestScore = score;
          bestVideo = video;
        }
      });

      return bestVideo || videos[0];
    }

    /**
     * สไตล์ CSS สำหรับ In-Tab Widget
     */
    injectStyles() {
      if (document.getElementById('mini-pip-global-styles')) return;

      const styleEl = document.createElement('style');
      styleEl.id = 'mini-pip-global-styles';
      styleEl.textContent = `
        #mini-pip-container {
          position: fixed;
          z-index: 2147483647;
          background: #000;
          box-shadow: 0 12px 40px rgba(0, 0, 0, 0.6), 0 0 1px 1px rgba(255, 255, 255, 0.2);
          border-radius: 12px;
          overflow: hidden;
          display: flex;
          flex-direction: column;
          transition: box-shadow 0.3s ease, opacity 0.2s ease;
          touch-action: none;
          min-width: 50px;
          min-height: 50px;
        }

        #mini-pip-container:hover {
          box-shadow: 0 16px 45px rgba(0, 0, 0, 0.7), 0 0 0 2px #00e5ff;
        }

        #mini-pip-video-wrapper {
          width: 100%;
          height: 100%;
          flex-grow: 1;
          background: #000;
          display: flex;
          align-items: center;
          justify-content: center;
          position: relative;
        }

        #mini-pip-video-wrapper video {
          width: 100% !important;
          height: 100% !important;
          max-width: none !important;
          max-height: none !important;
          object-fit: contain !important;
          position: static !important;
          margin: 0 !important;
          padding: 0 !important;
          border: none !important;
          border-radius: 0 !important;
        }

        #mini-pip-controls {
          position: absolute;
          top: 0;
          left: 0;
          right: 0;
          height: 38px;
          background: rgba(15, 15, 20, 0.75);
          backdrop-filter: blur(12px) saturate(160%);
          -webkit-backdrop-filter: blur(12px) saturate(160%);
          border-bottom: 1px solid rgba(255, 255, 255, 0.1);
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 0 8px;
          opacity: 0;
          transition: opacity 0.25s cubic-bezier(0.4, 0, 0.2, 1);
          z-index: 10;
          user-select: none;
        }

        #mini-pip-container:hover #mini-pip-controls {
          opacity: 1;
        }

        #mini-pip-opacity-header-panel {
          display: flex;
          align-items: center;
          gap: 4px;
          margin-right: 6px;
        }

        .mini-pip-btn {
          background: none;
          border: none;
          color: rgba(255, 255, 255, 0.85);
          cursor: pointer;
          width: 24px;
          height: 24px;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 6px;
          transition: all 0.2s ease;
          padding: 0;
          flex-shrink: 0;
        }

        .mini-pip-btn:hover {
          color: #00e5ff;
          background: rgba(255, 255, 255, 0.1);
          transform: scale(1.05);
        }

        .mini-pip-btn svg {
          width: 14px;
          height: 14px;
          fill: currentColor;
        }

        .mini-pip-btn.seek-btn svg {
          width: 16px;
          height: 16px;
        }

        .mini-pip-btn.close-btn:hover {
          color: #ff5252;
          background: rgba(255, 82, 82, 0.15);
        }

        #mini-pip-drag-handle {
          flex-grow: 1;
          height: 100%;
          cursor: move;
          display: flex;
          align-items: center;
          padding-left: 6px;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          font-size: 11px;
          color: rgba(255, 255, 255, 0.6);
          font-weight: 500;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .mini-pip-resize-handle {
          position: absolute;
          z-index: 20;
          opacity: 0;
          transition: opacity 0.25s ease;
          background: transparent;
        }

        #mini-pip-container:hover .mini-pip-resize-handle {
          opacity: 1;
        }

        .mini-pip-resize-handle-n {
          top: 0; left: 6px; right: 6px; height: 6px;
          cursor: ns-resize;
        }
        .mini-pip-resize-handle-s {
          bottom: 0; left: 6px; right: 6px; height: 6px;
          cursor: ns-resize;
        }
        .mini-pip-resize-handle-e {
          right: 0; top: 6px; bottom: 6px; width: 6px;
          cursor: ew-resize;
        }
        .mini-pip-resize-handle-w {
          left: 0; top: 6px; bottom: 6px; width: 6px;
          cursor: ew-resize;
        }

        .mini-pip-resize-handle-nw {
          top: 0; left: 0; width: 10px; height: 10px;
          cursor: nwse-resize;
          z-index: 21;
        }
        .mini-pip-resize-handle-ne {
          top: 0; right: 0; width: 10px; height: 10px;
          cursor: nesw-resize;
          z-index: 21;
        }
        .mini-pip-resize-handle-sw {
          bottom: 0; left: 0; width: 10px; height: 10px;
          cursor: nesw-resize;
          z-index: 21;
        }
        .mini-pip-resize-handle-se {
          bottom: 0; right: 0; width: 14px; height: 14px;
          cursor: nwse-resize;
          z-index: 21;
          background: linear-gradient(135deg, transparent 40%, rgba(255, 255, 255, 0.4) 40%, rgba(255, 255, 255, 0.4) 60%, transparent 60%, transparent 80%, rgba(255, 255, 255, 0.4) 80%);
          background-size: 4px 4px;
          border-bottom-right-radius: 12px;
        }

        #mini-pip-opacity-slider {
          -webkit-appearance: none;
          appearance: none;
          width: 45px;
          height: 3px;
          background: rgba(255, 255, 255, 0.3);
          outline: none;
          border-radius: 2px;
          cursor: pointer;
        }

        #mini-pip-opacity-slider::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #00e5ff;
          cursor: pointer;
          transition: transform 0.1s ease;
        }

        #mini-pip-opacity-slider::-webkit-slider-thumb:hover {
          transform: scale(1.3);
        }

        #mini-pip-progress-panel {
          position: absolute;
          bottom: 0;
          left: 0;
          right: 0;
          height: 32px;
          background: rgba(15, 15, 20, 0.75);
          backdrop-filter: blur(12px) saturate(160%);
          -webkit-backdrop-filter: blur(12px) saturate(160%);
          border-top: 1px solid rgba(255, 255, 255, 0.1);
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 0 8px;
          opacity: 0;
          transition: opacity 0.25s cubic-bezier(0.4, 0, 0.2, 1);
          z-index: 10;
          gap: 6px;
        }

        #mini-pip-container:hover #mini-pip-progress-panel {
          opacity: 1;
        }

        #mini-pip-timeline {
          flex-grow: 1;
          -webkit-appearance: none;
          appearance: none;
          height: 3px;
          background: rgba(255, 255, 255, 0.25);
          outline: none;
          border-radius: 1.5px;
          cursor: pointer;
        }

        #mini-pip-timeline::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #00e5ff;
          cursor: pointer;
          box-shadow: 0 0 4px rgba(0, 229, 255, 0.8);
        }

        #mini-pip-time-display {
          font-family: monospace;
          font-size: 10px;
          color: rgba(255, 255, 255, 0.85);
          white-space: nowrap;
        }

        .mini-pip-tiny #mini-pip-controls {
          display: none !important;
        }
        .mini-pip-tiny #mini-pip-progress-panel {
          display: none !important;
        }
      `;
      (document.head || document.documentElement).appendChild(styleEl);
    }

    /**
     * เปิดโหมด In-Tab Mini Floating PiP
     */
    async open() {
      if (this.container) {
        this.close();
      }
      if (this.pipWindow || this.isNativeVideoPipActive) {
        this.closeExternalPip();
      }

      const video = this.findTargetVideo();
      if (!video) {
        return false;
      }

      this.video = video;
      this.injectStyles();

      // บันทึกตำแหน่งดั้งเดิมด้วย Marker Node ป้องกันปัญหา React/DOM tree สับสน
      this.placeholderNode = document.createElement('div');
      this.placeholderNode.id = 'mini-pip-dom-placeholder';
      this.placeholderNode.style.display = 'none';

      const stylesToSave = ['width', 'height', 'position', 'maxWidth', 'maxHeight', 'objectFit', 'margin', 'padding', 'border', 'borderRadius'];
      stylesToSave.forEach(prop => {
        this.originalStyles[prop] = video.style[prop];
      });

      const rect = video.getBoundingClientRect();
      let videoRatio = (rect.width > 0 && rect.height > 0) ? (rect.width / rect.height) : (16 / 9);
      if (isNaN(videoRatio) || videoRatio <= 0) videoRatio = 16 / 9;

      this.savedWidth = Math.min(360, Math.max(160, window.innerWidth * 0.35));
      this.savedHeight = this.savedWidth / videoRatio;

      this.savedLeft = Math.max(10, window.innerWidth - this.savedWidth - 24);
      this.savedTop = Math.max(10, window.innerHeight - this.savedHeight - 24);

      this.container = document.createElement('div');
      this.container.id = 'mini-pip-container';
      this.container.style.width = `${Math.round(this.savedWidth)}px`;
      this.container.style.height = `${Math.round(this.savedHeight)}px`;
      this.container.style.left = `${Math.round(this.savedLeft)}px`;
      this.container.style.top = `${Math.round(this.savedTop)}px`;
      this.container.style.opacity = this.savedOpacity;

      const videoWrapper = document.createElement('div');
      videoWrapper.id = 'mini-pip-video-wrapper';

      const controls = document.createElement('div');
      controls.id = 'mini-pip-controls';

      // ปุ่ม เล่น/หยุด
      const playBtn = document.createElement('button');
      playBtn.className = 'mini-pip-btn';
      playBtn.id = 'mini-pip-play-btn';
      playBtn.title = 'เล่น / หยุดชั่วคราว';
      this.updatePlayBtnIcon(playBtn, video.paused);
      playBtn.addEventListener('click', this.togglePlay);

      // ย้อนกลับ 10 วิ
      const backwardBtn = document.createElement('button');
      backwardBtn.className = 'mini-pip-btn seek-btn';
      backwardBtn.id = 'mini-pip-backward-btn';
      backwardBtn.title = 'ย้อนกลับ 10 วินาที';
      backwardBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8zm-1.33 9.47c-.16-.27-.24-.63-.24-1.07v-.48c0-.44.08-.81.24-1.09.16-.28.39-.42.69-.42.29 0 .52.14.67.41.16.27.24.64.24 1.1v.48c0 .44-.08.81-.24 1.09-.16.28-.39.42-.68.42-.3 0-.53-.14-.68-.44zm.64-2.18c-.08 0-.14.05-.18.15-.04.1-.06.26-.06.47v.3c0 .22.02.37.06.47.04.1.1.15.18.15.08 0 .14-.05.18-.15.04-.1.06-.25.06-.47v-.3c0-.21-.02-.37-.06-.47-.04-.1-.1-.15-.18-.15zM8.4 10.97h.9v3.45H8.4V12.1h-.54v-.69c.27 0 .45-.15.54-.44z"/></svg>`;
      backwardBtn.addEventListener('click', this.seekBackward);

      // ข้ามไป 10 วิ
      const forwardBtn = document.createElement('button');
      forwardBtn.className = 'mini-pip-btn seek-btn';
      forwardBtn.id = 'mini-pip-forward-btn';
      forwardBtn.title = 'ไปข้างหน้า 10 วินาที';
      forwardBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M12 5V1l5 5-5 5V7c-3.31 0-6 2.69-6 6s2.69 6 6 6 6-2.69 6-6h2c0 4.42-3.58 8-8 8s-8-3.58-8-8 3.58-8 8-8zm1.33 9.47c.16-.27.24-.63.24-1.07v-.48c0-.44-.08-.81-.24-1.09-.16-.28-.39-.42-.69-.42-.29 0-.52.14-.67.41-.16.27-.24.64-.24 1.1v.48c0 .44.08.81.24 1.09.16.28.39.42.68.42.3 0 .53-.14.68-.44zm-.64-2.18c.08 0 .14.05.18.15.04.1.06.26-.06.47v.3c0 .22-.02.37-.06.47-.04.1-.1.15-.18.15-.08 0-.14-.05-.18-.15-.04-.1-.06-.25-.06-.47v-.3c0-.21.02-.37.06-.47.04-.1.1-.15.18-.15zM9.4 10.97H8.5v3.45h.9V12.1h.54v-.69c-.27 0-.45-.15-.54-.44z"/></svg>`;
      forwardBtn.addEventListener('click', this.seekForward);

      // ปิด/เปิดเสียง
      const muteBtn = document.createElement('button');
      muteBtn.className = 'mini-pip-btn';
      muteBtn.id = 'mini-pip-mute-btn';
      muteBtn.title = 'ปิด / เปิดเสียง';
      this.updateMuteBtnIcon(muteBtn, video.muted || video.volume === 0);
      muteBtn.addEventListener('click', this.toggleMute);

      // ด้ามจับลาก
      const dragHandle = document.createElement('div');
      dragHandle.id = 'mini-pip-drag-handle';
      dragHandle.textContent = document.title || 'Mini PiP';

      // แผงปรับความโปร่งแสง
      const opacityHeaderPanel = document.createElement('div');
      opacityHeaderPanel.id = 'mini-pip-opacity-header-panel';
      opacityHeaderPanel.title = 'ปรับความโปร่งแสงของหน้าต่าง';

      const opacityIcon = document.createElement('span');
      opacityIcon.style.cssText = 'color:rgba(255,255,255,0.75); display:flex; align-items:center; margin-right:2px;';
      opacityIcon.innerHTML = `<svg viewBox="0 0 24 24" style="width:11px; height:11px; fill:currentColor;"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93s3.05-7.44 7-7.93v15.86z"/></svg>`;

      const opacitySlider = document.createElement('input');
      opacitySlider.id = 'mini-pip-opacity-slider';
      opacitySlider.type = 'range';
      opacitySlider.min = '0.15';
      opacitySlider.max = '1.0';
      opacitySlider.step = '0.05';
      opacitySlider.value = this.savedOpacity.toString();
      opacitySlider.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        this.savedOpacity = val;
        this.container.style.opacity = val;
      });

      opacityHeaderPanel.appendChild(opacityIcon);
      opacityHeaderPanel.appendChild(opacitySlider);

      // ปุ่มสลับเป็น External PiP
      const nativePipBtn = document.createElement('button');
      nativePipBtn.className = 'mini-pip-btn';
      nativePipBtn.title = 'สลับเป็นหน้าต่างแยก (External PiP)';
      nativePipBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M19 11h-8v6h8v-6zm4 8V4.98C23 3.88 22.1 3 21 3H3c-1.1 0-2 .88-2 1.98V19c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2zm-2 .02H3V4.97h18v14.05z"/></svg>`;
      nativePipBtn.addEventListener('click', this.toggleNativePip);

      // ปุ่มปิด
      const closeBtn = document.createElement('button');
      closeBtn.className = 'mini-pip-btn close-btn';
      closeBtn.title = 'ปิดและกู้คืนวิดีโอ';
      closeBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12 19 6.41z"/></svg>`;
      closeBtn.addEventListener('click', this.close);

      controls.appendChild(playBtn);
      controls.appendChild(backwardBtn);
      controls.appendChild(forwardBtn);
      controls.appendChild(muteBtn);
      controls.appendChild(dragHandle);
      controls.appendChild(opacityHeaderPanel);
      controls.appendChild(nativePipBtn);
      controls.appendChild(closeBtn);

      // แถบแสดงผลเวลาด้านล่าง
      const progressPanel = document.createElement('div');
      progressPanel.id = 'mini-pip-progress-panel';

      const timeline = document.createElement('input');
      timeline.id = 'mini-pip-timeline';
      timeline.type = 'range';
      timeline.min = '0';
      timeline.max = '100';
      timeline.value = '0';
      timeline.addEventListener('input', this.onTimelineInput);
      timeline.addEventListener('mousedown', (e) => { this.isDraggingTimeline = true; e.stopPropagation(); });
      timeline.addEventListener('mouseup', (e) => { this.isDraggingTimeline = false; e.stopPropagation(); });

      const timeDisplay = document.createElement('div');
      timeDisplay.id = 'mini-pip-time-display';
      timeDisplay.textContent = '0:00 / 0:00';

      progressPanel.appendChild(timeline);
      progressPanel.appendChild(timeDisplay);

      this.container.appendChild(controls);
      this.container.appendChild(videoWrapper);
      this.container.appendChild(progressPanel);

      const targetRoot = document.fullscreenElement || document.body || document.documentElement;
      targetRoot.appendChild(this.container);

      // วาง placeholder ไว้ที่เดิมก่อนย้าย video
      if (video.parentNode) {
        video.parentNode.insertBefore(this.placeholderNode, video);
      }

      videoWrapper.appendChild(video);

      video.style.setProperty('width', '100%', 'important');
      video.style.setProperty('height', '100%', 'important');
      video.style.setProperty('max-width', 'none', 'important');
      video.style.setProperty('max-height', 'none', 'important');
      video.style.setProperty('object-fit', 'contain', 'important');
      video.style.setProperty('position', 'static', 'important');

      this.dragHelper = new DragHelper(dragHandle, this.container);

      const directions = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'];
      directions.forEach(dir => {
        const handleEl = document.createElement('div');
        handleEl.className = `mini-pip-resize-handle mini-pip-resize-handle-${dir}`;
        handleEl.dataset.direction = dir;
        this.container.appendChild(handleEl);

        const helper = new ResizeHelper(handleEl, this.container, (w, h) => {
          this.savedWidth = w;
          this.savedHeight = h;
          if (w < 110 || h < 110) {
            this.container.classList.add('mini-pip-tiny');
          } else {
            this.container.classList.remove('mini-pip-tiny');
          }
        });
        this.resizeHelpers.push(helper);
      });

      video.addEventListener('play', this.onVideoPlayStateChange);
      video.addEventListener('pause', this.onVideoPlayStateChange);
      video.addEventListener('volumechange', this.onVideoVolumeChange);
      video.addEventListener('timeupdate', this.onVideoTimeUpdate);

      if (!video.paused) {
        try {
          await video.play();
        } catch (err) {}
      }

      return true;
    }

    /**
     * ปิด In-Tab Mini PiP และคืนค่าวิดีโอกลับตำแหน่งเดิม
     */
    close() {
      if (!this.container || !this.video) return;

      this.video.removeEventListener('play', this.onVideoPlayStateChange);
      this.video.removeEventListener('pause', this.onVideoPlayStateChange);
      this.video.removeEventListener('volumechange', this.onVideoVolumeChange);
      this.video.removeEventListener('timeupdate', this.onVideoTimeUpdate);

      if (this.dragHelper) {
        this.dragHelper.destroy();
        this.dragHelper = null;
      }
      if (this.resizeHelpers && this.resizeHelpers.length > 0) {
        this.resizeHelpers.forEach(h => h.destroy());
        this.resizeHelpers = [];
      }

      for (const [prop, val] of Object.entries(this.originalStyles)) {
        this.video.style[prop] = val || '';
      }

      if (this.placeholderNode && this.placeholderNode.parentNode) {
        this.placeholderNode.parentNode.insertBefore(this.video, this.placeholderNode);
        this.placeholderNode.remove();
        this.placeholderNode = null;
      }

      this.container.remove();
      this.container = null;
      this.video = null;
      this.originalStyles = {};
    }

    togglePlay(e) {
      if (e) e.stopPropagation();
      if (!this.video) return;

      if (this.video.paused) {
        this.video.play().catch(() => {});
      } else {
        this.video.pause();
      }
    }

    updatePlayBtnIcon(btn, isPaused) {
      if (isPaused) {
        btn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>`;
      } else {
        btn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>`;
      }
    }

    onVideoPlayStateChange() {
      const playBtn = document.getElementById('mini-pip-play-btn');
      if (playBtn && this.video) {
        this.updatePlayBtnIcon(playBtn, this.video.paused);
      }
      if (this.pipWindow && this.pipWindow.document) {
        const extPlayBtn = this.pipWindow.document.getElementById('mini-pip-play-btn');
        if (extPlayBtn && this.video) {
          this.updatePlayBtnIcon(extPlayBtn, this.video.paused);
        }
      }
    }

    toggleMute(e) {
      if (e) e.stopPropagation();
      if (!this.video) return;
      this.video.muted = !this.video.muted;
    }

    updateMuteBtnIcon(btn, isMuted) {
      if (isMuted) {
        btn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.21.05-.42.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.03c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/></svg>`;
      } else {
        btn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>`;
      }
    }

    onVideoVolumeChange() {
      const muteBtn = document.getElementById('mini-pip-mute-btn');
      if (muteBtn && this.video) {
        this.updateMuteBtnIcon(muteBtn, this.video.muted || this.video.volume === 0);
      }
      if (this.pipWindow && this.pipWindow.document) {
        const extMuteBtn = this.pipWindow.document.getElementById('mini-pip-mute-btn');
        if (extMuteBtn && this.video) {
          this.updateMuteBtnIcon(extMuteBtn, this.video.muted || this.video.volume === 0);
        }
      }
    }

    seekBackward(e) {
      if (e) e.stopPropagation();
      if (!this.video) return;
      this.video.currentTime = Math.max(0, this.video.currentTime - 10);
    }

    seekForward(e) {
      if (e) e.stopPropagation();
      if (!this.video) return;
      this.video.currentTime = Math.min(this.video.duration || 0, this.video.currentTime + 10);
    }

    onVideoTimeUpdate() {
      if (!this.video) return;

      const currentTime = this.video.currentTime;
      const duration = this.video.duration || 0;

      const formatTime = (secs) => {
        if (isNaN(secs) || secs === Infinity) return "0:00";
        const h = Math.floor(secs / 3600);
        const m = Math.floor((secs % 3600) / 60);
        const s = Math.floor(secs % 60);
        const parts = [];
        if (h > 0) parts.push(h);
        parts.push(h > 0 && m < 10 ? `0${m}` : m);
        parts.push(s < 10 ? `0${s}` : s);
        return parts.join(":");
      };

      const timeStr = `${formatTime(currentTime)} / ${formatTime(duration)}`;

      const timeline = document.getElementById('mini-pip-timeline');
      const timeDisplay = document.getElementById('mini-pip-time-display');

      if (timeline && !this.isDraggingTimeline) {
        const pct = duration > 0 ? (currentTime / duration) * 100 : 0;
        timeline.value = pct.toString();
      }
      if (timeDisplay) {
        timeDisplay.textContent = timeStr;
      }

      if (this.pipWindow && this.pipWindow.document) {
        const extTimeline = this.pipWindow.document.getElementById('mini-pip-timeline');
        const extTimeDisplay = this.pipWindow.document.getElementById('mini-pip-time-display');

        if (extTimeline && !this.isDraggingTimeline) {
          const pct = duration > 0 ? (currentTime / duration) * 100 : 0;
          extTimeline.value = pct.toString();
        }
        if (extTimeDisplay) {
          extTimeDisplay.textContent = timeStr;
        }
      }
    }

    onTimelineInput(e) {
      if (!this.video || !this.video.duration) return;
      const val = parseFloat(e.target.value);
      const time = (val / 100) * this.video.duration;
      this.video.currentTime = time;
    }

    /**
     * ดักฟังเมื่อวิดีโอออกจาก Native PiP
     */
    onNativePipLeave() {
      this.isNativeVideoPipActive = false;
    }

    /**
     * เปิดหน้าต่างแยก External PiP (Smart Dual Engine)
     * ลำดับ: 1. Document Picture-in-Picture -> 2. Standard Native Video PiP Fallback
     */
    async openExternalPip() {
      if (this.pipWindow || this.isNativeVideoPipActive || document.pictureInPictureElement) {
        this.closeExternalPip();
        return true;
      }

      if (this.container) {
        this.close();
      }

      const video = this.findTargetVideo();
      if (!video) {
        return false;
      }

      this.video = video;

      // พยายามปลดล็อก attribute ป้องกัน PiP ของเบราว์เซอร์
      try {
        video.removeAttribute('disablepictureinpicture');
        video.disablePictureInPicture = false;
      } catch (e) {}

      // ENGINE 1: พยายามใช้ Document Picture-in-Picture API ก่อน
      if (window.documentPictureInPicture && typeof window.documentPictureInPicture.requestWindow === 'function') {
        try {
          const rect = video.getBoundingClientRect();
          const currentWidth = Math.max(320, rect.width > 0 ? Math.round(rect.width) : 360);
          const currentHeight = Math.max(180, rect.height > 0 ? Math.round(rect.height) : 202);

          const pipWindow = await window.documentPictureInPicture.requestWindow({
            width: currentWidth,
            height: currentHeight,
          });

          this.pipWindow = pipWindow;

          this.placeholderNode = document.createElement('div');
          this.placeholderNode.id = 'mini-pip-dom-placeholder-external';
          this.placeholderNode.style.display = 'none';

          const stylesToSave = ['width', 'height', 'position', 'maxWidth', 'maxHeight', 'objectFit', 'margin', 'padding', 'border', 'borderRadius'];
          stylesToSave.forEach(prop => {
            this.originalStyles[prop] = video.style[prop];
          });

          pipWindow.addEventListener("pagehide", () => {
            this.closeExternalPip();
          });

          // สำเนา Stylesheet
          Array.from(document.styleSheets).forEach((styleSheet) => {
            try {
              if (styleSheet.cssRules) {
                const newStyleEl = pipWindow.document.createElement('style');
                Array.from(styleSheet.cssRules).forEach((rule) => {
                  newStyleEl.appendChild(pipWindow.document.createTextNode(rule.cssText));
                });
                pipWindow.document.head.appendChild(newStyleEl);
              }
            } catch (e) {
              if (styleSheet.href) {
                const linkEl = pipWindow.document.createElement('link');
                linkEl.rel = 'stylesheet';
                linkEl.href = styleSheet.href;
                pipWindow.document.head.appendChild(linkEl);
              }
            }
          });

          const pipWrapper = pipWindow.document.createElement('div');
          pipWrapper.id = 'mini-pip-container';
          pipWrapper.style.cssText = 'position: relative; width: 100vw; height: 100vh; display: flex; flex-direction: column; overflow: hidden; border-radius: 0; box-shadow: none;';

          const videoWrapper = pipWindow.document.createElement('div');
          videoWrapper.id = 'mini-pip-video-wrapper';

          const controls = pipWindow.document.createElement('div');
          controls.id = 'mini-pip-controls';
          controls.style.opacity = '0';

          const extPlayBtn = pipWindow.document.createElement('button');
          extPlayBtn.className = 'mini-pip-btn';
          extPlayBtn.id = 'mini-pip-play-btn';
          extPlayBtn.title = 'เล่น / หยุดชั่วคราว';
          this.updatePlayBtnIcon(extPlayBtn, video.paused);
          extPlayBtn.addEventListener('click', this.togglePlay);

          const extBackwardBtn = pipWindow.document.createElement('button');
          extBackwardBtn.className = 'mini-pip-btn seek-btn';
          extBackwardBtn.title = 'ย้อนกลับ 10 วินาที';
          extBackwardBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8zm-1.33 9.47c-.16-.27-.24-.63-.24-1.07v-.48c0-.44.08-.81.24-1.09.16-.28.39-.42.69-.42.29 0 .52.14.67.41.16.27.24.64.24 1.1v.48c0 .44-.08.81-.24 1.09-.16.28-.39.42-.68.42-.3 0-.53-.14-.68-.44zm.64-2.18c-.08 0-.14.05-.18.15-.04.1-.06.26-.06.47v.3c0 .22.02.37.06.47.04.1.1.15.18.15.08 0 .14-.05.18-.15.04-.1.06-.25.06-.47v-.3c0-.21-.02-.37-.06-.47-.04-.1-.1-.15-.18-.15zM8.4 10.97h.9v3.45H8.4V12.1h-.54v-.69c.27 0 .45-.15.54-.44z"/></svg>`;
          extBackwardBtn.addEventListener('click', this.seekBackward);

          const extForwardBtn = pipWindow.document.createElement('button');
          extForwardBtn.className = 'mini-pip-btn seek-btn';
          extForwardBtn.title = 'ไปข้างหน้า 10 วินาที';
          extForwardBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M12 5V1l5 5-5 5V7c-3.31 0-6 2.69-6 6s2.69 6 6 6 6-2.69 6-6h2c0 4.42-3.58 8-8 8s-8-3.58-8-8 3.58-8 8-8zm1.33 9.47c.16-.27.24-.63.24-1.07v-.48c0-.44-.08-.81-.24-1.09-.16-.28-.39-.42-.69-.42-.29 0-.52.14-.67.41-.16.27-.24.64-.24 1.1v.48c0 .44.08.81.24 1.09.16.28.39.42.68.42.3 0 .53-.14.68-.44zm-.64-2.18c.08 0 .14.05.18.15.04.1.06.26-.06.47v.3c0 .22-.02.37-.06.47-.04.1-.1.15-.18.15-.08 0-.14-.05-.18-.15-.04-.1-.06-.25-.06-.47v-.3c0-.21.02-.37.06-.47.04-.1.1-.15.18-.15zM9.4 10.97H8.5v3.45h.9V12.1h.54v-.69c-.27 0-.45-.15-.54-.44z"/></svg>`;
          extForwardBtn.addEventListener('click', this.seekForward);

          const extMuteBtn = pipWindow.document.createElement('button');
          extMuteBtn.className = 'mini-pip-btn';
          extMuteBtn.id = 'mini-pip-mute-btn';
          extMuteBtn.title = 'ปิด / เปิดเสียง';
          this.updateMuteBtnIcon(extMuteBtn, video.muted || video.volume === 0);
          extMuteBtn.addEventListener('click', this.toggleMute);

          const extSpacer = pipWindow.document.createElement('div');
          extSpacer.style.flexGrow = '1';

          controls.appendChild(extPlayBtn);
          controls.appendChild(extBackwardBtn);
          controls.appendChild(extForwardBtn);
          controls.appendChild(extMuteBtn);
          controls.appendChild(extSpacer);

          const progressPanel = pipWindow.document.createElement('div');
          progressPanel.id = 'mini-pip-progress-panel';
          progressPanel.style.opacity = '0';

          const extTimeline = pipWindow.document.createElement('input');
          extTimeline.id = 'mini-pip-timeline';
          extTimeline.type = 'range';
          extTimeline.min = '0';
          extTimeline.max = '100';
          extTimeline.value = '0';
          extTimeline.addEventListener('input', this.onTimelineInput);
          extTimeline.addEventListener('mousedown', (e) => { this.isDraggingTimeline = true; e.stopPropagation(); });
          extTimeline.addEventListener('mouseup', (e) => { this.isDraggingTimeline = false; e.stopPropagation(); });

          const extTimeDisplay = pipWindow.document.createElement('div');
          extTimeDisplay.id = 'mini-pip-time-display';
          extTimeDisplay.textContent = '0:00 / 0:00';

          progressPanel.appendChild(extTimeline);
          progressPanel.appendChild(extTimeDisplay);

          pipWrapper.addEventListener('mouseenter', () => {
            controls.style.opacity = '1';
            progressPanel.style.opacity = '1';
          });
          pipWrapper.addEventListener('mouseleave', () => {
            controls.style.opacity = '0';
            progressPanel.style.opacity = '0';
          });

          pipWrapper.appendChild(controls);
          pipWrapper.appendChild(videoWrapper);
          pipWrapper.appendChild(progressPanel);

          pipWindow.document.body.style.margin = "0";
          pipWindow.document.body.style.background = "#000";
          pipWindow.document.body.style.overflow = "hidden";
          pipWindow.document.body.appendChild(pipWrapper);

          if (video.parentNode) {
            video.parentNode.insertBefore(this.placeholderNode, video);
          }

          video.style.setProperty('width', '100%', 'important');
          video.style.setProperty('height', '100%', 'important');
          video.style.setProperty('max-width', 'none', 'important');
          video.style.setProperty('max-height', 'none', 'important');
          video.style.setProperty('object-fit', 'contain', 'important');
          video.style.setProperty('position', 'static', 'important');
          
          videoWrapper.appendChild(video);

          video.addEventListener('play', this.onVideoPlayStateChange);
          video.addEventListener('pause', this.onVideoPlayStateChange);
          video.addEventListener('volumechange', this.onVideoVolumeChange);
          video.addEventListener('timeupdate', this.onVideoTimeUpdate);

          if (!video.paused) {
            video.play().catch(() => {});
          }

          return true;
        } catch (err) {
          console.warn("Document PiP failed, falling back to Standard Native PiP:", err);
          this.pipWindow = null;
        }
      }

      // ENGINE 2 (FALLBACK): Standard Native Video Picture-in-Picture
      if (typeof video.requestPictureInPicture === 'function') {
        try {
          await video.requestPictureInPicture();
          this.isNativeVideoPipActive = true;
          return true;
        } catch (nativeErr) {
          console.error("Standard Native PiP failed:", nativeErr);
          this.isNativeVideoPipActive = false;
          return false;
        }
      }

      return false;
    }

    /**
     * ปิดหน้าต่างแยก External PiP
     */
    closeExternalPip() {
      // ปิด Standard Native PiP หากเปิดอยู่
      if (document.pictureInPictureElement) {
        try {
          document.exitPictureInPicture().catch(() => {});
        } catch (e) {}
      }
      this.isNativeVideoPipActive = false;

      if (!this.video && !this.pipWindow) return;

      if (this.video) {
        this.video.removeEventListener('play', this.onVideoPlayStateChange);
        this.video.removeEventListener('pause', this.onVideoPlayStateChange);
        this.video.removeEventListener('volumechange', this.onVideoVolumeChange);
        this.video.removeEventListener('timeupdate', this.onVideoTimeUpdate);

        for (const [prop, val] of Object.entries(this.originalStyles)) {
          this.video.style[prop] = val || '';
        }

        if (this.placeholderNode && this.placeholderNode.parentNode) {
          this.placeholderNode.parentNode.insertBefore(this.video, this.placeholderNode);
          this.placeholderNode.remove();
          this.placeholderNode = null;
        }
      }

      if (this.pipWindow) {
        try {
          this.pipWindow.close();
        } catch (e) {}
        this.pipWindow = null;
      }

      this.video = null;
      this.originalStyles = {};
    }

    async toggleNativePip(e) {
      if (e) e.stopPropagation();
      await this.openExternalPip();
    }
  }

  // สร้าง Instance สำหรับเฟรมนี้
  const manager = new MiniPipManager();

  // รับ Message จาก Background / Popup
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || !message.action) return false;

    // ตรวจสอบความพร้อมของ Content Script
    if (message.action === "ping") {
      sendResponse({ status: "pong" });
      return true;
    }

    // สำรวจวิดีโอในเฟรมนี้
    if (message.action === "probeVideo") {
      const videos = queryAllVideosDeep(document);
      let bestArea = 0;
      let isPlaying = false;

      videos.forEach((v) => {
        const rect = v.getBoundingClientRect();
        const area = rect.width * rect.height;
        if (area > bestArea) bestArea = area;
        if (!v.paused && !v.ended && v.readyState > 0) isPlaying = true;
      });

      chrome.runtime.sendMessage({
        type: "probeResult",
        reqId: message.reqId,
        data: {
          hasVideo: videos.length > 0,
          isPlaying,
          bestArea,
          isIntabActive: manager.container !== null,
          isExternalActive: manager.pipWindow !== null || manager.isNativeVideoPipActive || document.pictureInPictureElement !== null,
          isTop: window === window.top
        }
      });
      return true;
    }

    // Toggle In-Tab Mini PiP
    if (message.action === "toggleMiniPiP") {
      if (manager.container) {
        manager.close();
        sendResponse({ status: "closed", mode: "intab" });
      } else {
        manager.open().then((success) => {
          sendResponse({ status: success ? "opened" : "failed", mode: "intab" });
        }).catch(() => {
          sendResponse({ status: "failed", mode: "intab" });
        });
      }
      return true;
    }

    // Toggle External PiP
    if (message.action === "toggleExternalPiP") {
      if (manager.pipWindow || manager.isNativeVideoPipActive || document.pictureInPictureElement) {
        manager.closeExternalPip();
        sendResponse({ status: "closed", mode: "external" });
      } else {
        manager.openExternalPip().then((success) => {
          sendResponse({ status: success ? "opened" : "failed", mode: "external" });
        }).catch(() => {
          sendResponse({ status: "failed", mode: "external" });
        });
      }
      return true;
    }

    // ตรวจสอบความพร้อมของวิดีโอ
    if (message.action === "checkVideoAvailability") {
      const hasVideo = queryAllVideosDeep(document).length > 0;
      const isIntabActive = manager.container !== null;
      const isExternalActive = manager.pipWindow !== null || manager.isNativeVideoPipActive || document.pictureInPictureElement !== null;
      sendResponse({ hasVideo, isIntabActive, isExternalActive });
      return true;
    }

    return false;
  });

})();
