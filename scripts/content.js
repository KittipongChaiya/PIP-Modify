/**
 * Mini Picture-in-Picture Extension
 * Content Script (content.js)
 * 
 * ทำหน้าที่สร้าง Floating Widget ครอบวิดีโอในหน้าเว็บและควบคุมการย่อขยายขนาดได้อิสระถึง 50x50px
 */

(function () {
  // ป้องกันการโหลดซ้ำซ้อนในหน้านั้นๆ
  if (window.MiniPipInitialized) return;
  window.MiniPipInitialized = true;

  /**
   * ค้นหา <video> ทั้งหมดแบบเจาะลึก ครอบคลุมทั้ง Light DOM และ Shadow DOM
   * (querySelectorAll ปกติจะมองไม่เห็นวิดีโอที่ซ่อนอยู่ใน Shadow Root ของ Web Component)
   * @param {Document|ShadowRoot|Element} root
   * @returns {HTMLVideoElement[]}
   */
  function queryAllVideosDeep(root) {
    const results = [];
    const seen = new Set();

    const visit = (node) => {
      if (!node || seen.has(node)) return;
      seen.add(node);

      let elements;
      try {
        elements = node.querySelectorAll('*');
      } catch (e) {
        return; // บางโหนดอาจเข้าถึงไม่ได้ (เช่น closed shadow root)
      }

      elements.forEach((el) => {
        if (el.tagName === 'VIDEO') {
          results.push(el);
        }
        // เจาะลงไปใน Shadow DOM แบบ open หากมี
        if (el.shadowRoot) {
          visit(el.shadowRoot);
        }
      });
    };

    visit(root);
    return results;
  }

  // คลาสที่ช่วยจัดการเรื่องการลากวาง (Drag)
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
      // อนุญาตเฉพาะคลิกซ้าย
      if (e.button !== 0) return;
      // ป้องกันการลากเมื่อกดปุ่มควบคุมอื่นๆ ในแถบ
      if (e.target.closest('button') || e.target.closest('input')) return;

      this.isDragging = true;
      this.startX = e.clientX;
      this.startY = e.clientY;

      const rect = this.target.getBoundingClientRect();
      this.startLeft = rect.left;
      this.startTop = rect.top;

      // บังคับเปลี่ยนตำแหน่งเป็น fixed เพื่อความแม่นยำ
      this.target.style.left = `${this.startLeft}px`;
      this.target.style.top = `${this.startTop}px`;
      this.target.style.bottom = 'auto';
      this.target.style.right = 'auto';

      document.addEventListener('mousemove', this.onMouseMove);
      document.addEventListener('mouseup', this.onMouseUp);
      
      // ป้องกันการเลือกข้อความระหว่างลาก
      e.preventDefault();
    }

    onMouseMove(e) {
      if (!this.isDragging) return;
      const dx = e.clientX - this.startX;
      const dy = e.clientY - this.startY;

      let newLeft = this.startLeft + dx;
      let newTop = this.startTop + dy;

      // จำกัดขอบเขตให้อยู่ในหน้าจอ (Viewport Boundaries)
      const rect = this.target.getBoundingClientRect();
      const maxLeft = window.innerWidth - rect.width;
      const maxTop = window.innerHeight - rect.height;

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

  // คลาสที่ช่วยจัดการเรื่องการปรับขนาด (Resize) จาก 8 ทิศทาง
  class ResizeHelper {
    constructor(handle, target, onResizeCallback) {
      this.handle = handle;
      this.target = target;
      this.onResizeCallback = onResizeCallback;
      this.direction = handle.dataset.direction || 'se'; // ทิศทาง: n, s, e, w, nw, ne, sw, se
      this.isResizing = false;
      this.startX = 0;
      this.startY = 0;
      this.startWidth = 0;
      this.startHeight = 0;
      this.startLeft = 0;
      this.startTop = 0;
      this.aspectRatio = 16 / 9; // ค่าเริ่มต้น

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
      this.aspectRatio = this.startWidth / this.startHeight;

      // ปรับปรุงสไตล์ left/top เป็น fixed เพื่อลดอาการหน้าต่างดิ้นระหว่าง resize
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

      // คำนวณขนาดและตำแหน่งตามทิศทาง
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

      // ขีดจำกัดขนาดขั้นต่ำ (50px) และขั้นสูงสุด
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

      // กู้คืนพิกัดกรณี Clamp ขนาดดึงขอบซ้ายหรือบน
      if (isClamped) {
        if (dir === 'w' || dir === 'sw' || dir === 'nw') {
          newLeft = this.startLeft + (this.startWidth - newWidth);
        }
        if (dir === 'n' || dir === 'ne' || dir === 'nw') {
          newTop = this.startTop + (this.startHeight - newHeight);
        }
      }

      // ป้องกันการลากขยายตกขอบบนและซ้ายของหน้าจอ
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

      this.target.style.width = `${newWidth}px`;
      this.target.style.height = `${newHeight}px`;
      this.target.style.left = `${newLeft}px`;
      this.target.style.top = `${newTop}px`;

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

  // ตัวควบคุมการทำงานหลักของ Mini Picture-in-Picture
  class MiniPipManager {
    constructor() {
      this.container = null;
      this.video = null;
      this.pipWindow = null; // หน้าต่างแยก Native Document PiP
      this.originalParent = null;
      this.originalSibling = null;
      this.originalStyles = {};
      this.dragHelper = null;
      this.resizeHelpers = []; // อาเรย์เก็บ ResizeHelpers 8 ทิศทาง
      this.savedWidth = 320;
      this.savedHeight = 180;
      this.savedOpacity = 1.0;
      this.savedLeft = null;
      this.savedTop = null;
      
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
      this.isDraggingTimeline = false;
    }

    // ค้นหาวิดีโอในหน้าเว็บปัจจุบัน (รวมถึงที่ซ่อนใน Shadow DOM)
    findTargetVideo() {
      const videos = queryAllVideosDeep(document);
      if (videos.length === 0) return null;
      
      // 1. คืนค่าวิดีโอที่กำลังเล่นอยู่ (Active)
      const activeVideo = videos.find(v => !v.paused && v.readyState > 0);
      if (activeVideo) return activeVideo;
      
      // 2. คืนค่าวิดีโอที่มองเห็นได้เด่นที่สุด (มีขนาดใหญ่สุดในหน้าจอ)
      let bestVideo = videos[0];
      let maxArea = 0;
      videos.forEach(v => {
        const rect = v.getBoundingClientRect();
        const area = rect.width * rect.height;
        if (area > maxArea) {
          maxArea = area;
          bestVideo = v;
        }
      });
      
      return bestVideo;
    }

    // เตรียมสไตล์ CSS สำหรับ Inject เข้าเพจ
    injectStyles() {
      if (document.getElementById('mini-pip-global-styles')) return;

      const styleEl = document.createElement('style');
      styleEl.id = 'mini-pip-global-styles';
      styleEl.textContent = `
        #mini-pip-container {
          position: fixed;
          z-index: 2147483647; /* ค่าสูงสุดเพื่อให้ลอยเหนือทุกอย่าง */
          background: #000;
          box-shadow: 0 12px 40px rgba(0, 0, 0, 0.6), 0 0 1px 1px rgba(255, 255, 255, 0.2);
          border-radius: 12px;
          overflow: hidden;
          display: flex;
          flex-direction: column;
          transition: box-shadow 0.3s ease, opacity 0.2s ease;
          touch-action: none;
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

        /* Glassmorphism Control Bar */
        #mini-pip-controls {
          position: absolute;
          top: 0;
          left: 0;
          right: 0;
          height: 38px;
          background: rgba(15, 15, 20, 0.65);
          backdrop-filter: blur(12px) saturate(160%);
          -webkit-backdrop-filter: blur(12px) saturate(160%);
          border-bottom: 1px solid rgba(255, 255, 255, 0.08);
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

        /* แถบปรับความโปร่งแสงในแถบควบคุมด้านบน */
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

        /* 8-Directional Resize Handles */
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

        /* Edge Handles */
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

        /* Corner Handles */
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

        /* สไลเดอร์ปรับความทึบแสง */
        #mini-pip-opacity-slider {
          -webkit-appearance: none;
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

        /* แถบการเล่นแสดงเวลาของวิดีโอด้านล่าง */
        #mini-pip-progress-panel {
          position: absolute;
          bottom: 0;
          left: 0;
          right: 0;
          height: 32px;
          background: rgba(15, 15, 20, 0.65);
          backdrop-filter: blur(12px) saturate(160%);
          -webkit-backdrop-filter: blur(12px) saturate(160%);
          border-top: 1px solid rgba(255, 255, 255, 0.08);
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
          color: rgba(255, 255, 255, 0.8);
          white-space: nowrap;
        }

        /* ซ่อนแถบควบคุมเมื่อขนาดเล็กมาก (เช่น ต่ำกว่า 110px) */
        .mini-pip-tiny #mini-pip-controls {
          display: none !important;
        }
        .mini-pip-tiny #mini-pip-progress-panel {
          display: none !important;
        }
      `;
      document.head.appendChild(styleEl);
    }

    // ฟังก์ชันเปิดใช้งานโหมด Mini PiP
    async open() {
      // หากเปิดอยู่แล้ว ให้ปิดก่อนเพื่อความถูกต้อง
      if (this.container) {
        this.close();
      }

      const video = this.findTargetVideo();
      if (!video) {
        alert("ไม่พบวิดีโอที่สามารถย่อขนาดได้ในหน้าเว็บนี้");
        return false;
      }

      this.video = video;
      this.injectStyles();

      // บันทึกตำแหน่งและสไตล์เดิมของวิดีโอเอาไว้เพื่อนำกลับไปใส่จุดเดิมเมื่อปิด
      this.originalParent = video.parentNode;
      this.originalSibling = video.nextSibling;
      
      const stylesToSave = ['width', 'height', 'position', 'maxWidth', 'maxHeight', 'objectFit', 'margin', 'padding', 'border', 'borderRadius'];
      stylesToSave.forEach(prop => {
        this.originalStyles[prop] = video.style[prop];
      });

      // ดึงสัดส่วนวิดีโอ (Aspect Ratio)
      const rect = video.getBoundingClientRect();
      let videoRatio = rect.width / rect.height;
      if (isNaN(videoRatio) || videoRatio <= 0) {
        videoRatio = 16 / 9;
      }

      // คำนวณขนาดเริ่มต้นของหน้าต่าง PiP (ให้พอเหมาะกับขนาดเดิมของหน้าจอแต่ไม่เกิน 400px)
      this.savedWidth = Math.min(360, window.innerWidth * 0.4);
      this.savedHeight = this.savedWidth / videoRatio;

      // พิกัดเริ่มต้นให้อยู่มุมล่างขวาของหน้าจอ
      this.savedLeft = window.innerWidth - this.savedWidth - 24;
      this.savedTop = window.innerHeight - this.savedHeight - 24;

      // สร้างโครงสร้าง HTML สำหรับ Mini PiP Container
      this.container = document.createElement('div');
      this.container.id = 'mini-pip-container';
      this.container.style.width = `${this.savedWidth}px`;
      this.container.style.height = `${this.savedHeight}px`;
      this.container.style.left = `${this.savedLeft}px`;
      this.container.style.top = `${this.savedTop}px`;
      this.container.style.opacity = this.savedOpacity;

      const videoWrapper = document.createElement('div');
      videoWrapper.id = 'mini-pip-video-wrapper';

      // ส่วนหัวและแถบควบคุม (Control Bar)
      const controls = document.createElement('div');
      controls.id = 'mini-pip-controls';

      // ปุ่ม เล่น/หยุด
      const playBtn = document.createElement('button');
      playBtn.className = 'mini-pip-btn';
      playBtn.id = 'mini-pip-play-btn';
      playBtn.title = 'เล่น / หยุดชั่วคราว';
      this.updatePlayBtnIcon(playBtn, video.paused);
      playBtn.addEventListener('click', this.togglePlay);

      // ปุ่มย้อนหลัง 10 วินาที
      const backwardBtn = document.createElement('button');
      backwardBtn.className = 'mini-pip-btn seek-btn';
      backwardBtn.id = 'mini-pip-backward-btn';
      backwardBtn.title = 'ย้อนกลับ 10 วินาที';
      backwardBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8zm-1.33 9.47c-.16-.27-.24-.63-.24-1.07v-.48c0-.44.08-.81.24-1.09.16-.28.39-.42.69-.42.29 0 .52.14.67.41.16.27.24.64.24 1.1v.48c0 .44-.08.81-.24 1.09-.16.28-.39.42-.68.42-.3 0-.53-.14-.68-.44zm.64-2.18c-.08 0-.14.05-.18.15-.04.1-.06.26-.06.47v.3c0 .22.02.37.06.47.04.1.1.15.18.15.08 0 .14-.05.18-.15.04-.1.06-.25.06-.47v-.3c0-.21-.02-.37-.06-.47-.04-.1-.1-.15-.18-.15zM8.4 10.97h.9v3.45H8.4V12.1h-.54v-.69c.27 0 .45-.15.54-.44z"/></svg>`;
      backwardBtn.addEventListener('click', this.seekBackward);

      // ปุ่มไปข้างหน้า 10 วินาที
      const forwardBtn = document.createElement('button');
      forwardBtn.className = 'mini-pip-btn seek-btn';
      forwardBtn.id = 'mini-pip-forward-btn';
      forwardBtn.title = 'ไปข้างหน้า 10 วินาที';
      forwardBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M12 5V1l5 5-5 5V7c-3.31 0-6 2.69-6 6s2.69 6 6 6 6-2.69 6-6h2c0 4.42-3.58 8-8 8s-8-3.58-8-8 3.58-8 8-8zm1.33 9.47c.16-.27.24-.63.24-1.07v-.48c0-.44-.08-.81-.24-1.09-.16-.28-.39-.42-.69-.42-.29 0-.52.14-.67.41-.16.27-.24.64-.24 1.1v.48c0 .44.08.81.24 1.09.16.28.39.42.68.42.3 0 .53-.14.68-.44zm-.64-2.18c.08 0 .14.05.18.15.04.1.06.26-.06.47v.3c0 .22-.02.37-.06.47-.04.1-.1.15-.18.15-.08 0-.14-.05-.18-.15-.04-.1-.06-.25-.06-.47v-.3c0-.21.02-.37.06-.47.04-.1.1-.15.18-.15zM9.4 10.97H8.5v3.45h.9V12.1h.54v-.69c-.27 0-.45-.15-.54-.44z"/></svg>`;
      forwardBtn.addEventListener('click', this.seekForward);

      // ปุ่ม ปิดเสียง/เปิดเสียง
      const muteBtn = document.createElement('button');
      muteBtn.className = 'mini-pip-btn';
      muteBtn.id = 'mini-pip-mute-btn';
      muteBtn.title = 'ปิด / เปิดเสียง';
      this.updateMuteBtnIcon(muteBtn, video.muted || video.volume === 0);
      muteBtn.addEventListener('click', this.toggleMute);

      // ด้ามจับสำหรับลากย้าย (Drag Handle)
      const dragHandle = document.createElement('div');
      dragHandle.id = 'mini-pip-drag-handle';
      dragHandle.textContent = document.title || 'Mini PiP';

      // แผงสไลเดอร์ Opacity บน Header (ย้ายจากด้านล่างขึ้นมาด้านบน)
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

      // ปุ่มเปิด Native Document PiP
      const nativePipBtn = document.createElement('button');
      nativePipBtn.className = 'mini-pip-btn';
      nativePipBtn.title = 'สลับเป็นหน้าต่างแยก (Native Document PiP)';
      nativePipBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M19 11h-8v6h8v-6zm4 8V4.98C23 3.88 22.1 3 21 3H3c-1.1 0-2 .88-2 1.98V19c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2zm-2 .02H3V4.97h18v14.05z"/></svg>`;
      nativePipBtn.addEventListener('click', this.toggleNativePip);
      
      // ปิดการใช้ Native PiP หากเบราว์เซอร์ไม่รองรับ Document Picture-in-Picture
      if (!window.documentPictureInPicture) {
        nativePipBtn.style.display = 'none';
      }

      // ปุ่มปิด Mini PiP
      const closeBtn = document.createElement('button');
      closeBtn.className = 'mini-pip-btn close-btn';
      closeBtn.title = 'ปิดและกู้คืนวิดีโอ';
      closeBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12 19 6.41z"/></svg>`;
      closeBtn.addEventListener('click', this.close);

      // จัดระเบียบปุ่มในแถบควบคุมด้านบน
      controls.appendChild(playBtn);
      controls.appendChild(backwardBtn);
      controls.appendChild(forwardBtn);
      controls.appendChild(muteBtn);
      controls.appendChild(dragHandle);
      controls.appendChild(opacityHeaderPanel);
      controls.appendChild(nativePipBtn);
      controls.appendChild(closeBtn);

      // แถบการเล่นแสดงเวลาของวิดีโอด้านล่าง (Progress / Playback timeline panel)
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

      // พรีเซ็นต์และประกอบ DOM
      this.container.appendChild(controls);
      this.container.appendChild(videoWrapper);
      this.container.appendChild(progressPanel);

      document.body.appendChild(this.container);

      // ย้ายวิดีโอเข้ามาที่ Wrapper ของ Mini PiP
      videoWrapper.appendChild(video);

      // ปรับแต่ง CSS วิดีโอให้เต็มกรอบแบบ Important
      video.style.setProperty('width', '100%', 'important');
      video.style.setProperty('height', '100%', 'important');
      video.style.setProperty('max-width', 'none', 'important');
      video.style.setProperty('max-height', 'none', 'important');
      video.style.setProperty('object-fit', 'contain', 'important');
      video.style.setProperty('position', 'static', 'important');

      // เริ่มการทำงานระบบลาก
      this.dragHelper = new DragHelper(dragHandle, this.container);

      // สร้างด้ามจับสำหรับดึงขยายขนาดรอบตัว (8-Directional Resize Handles)
      const directions = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'];
      directions.forEach(dir => {
        const handleEl = document.createElement('div');
        handleEl.className = `mini-pip-resize-handle mini-pip-resize-handle-${dir}`;
        handleEl.dataset.direction = dir;
        this.container.appendChild(handleEl);

        const helper = new ResizeHelper(handleEl, this.container, (w, h) => {
          this.savedWidth = w;
          this.savedHeight = h;
          // จัดการกรณีที่มีขนาดเล็กมาก ให้ซ่อนปุ่มควบคุมไม่ให้เกะกะสายตา
          if (w < 110 || h < 110) {
            this.container.classList.add('mini-pip-tiny');
          } else {
            this.container.classList.remove('mini-pip-tiny');
          }
        });
        this.resizeHelpers.push(helper);
      });

      // ดักฟังเหตุการณ์การเปลี่ยนของตัวเล่นเพื่ออัปเดตไอคอนในแถบควบคุมให้ซิงค์กัน
      video.addEventListener('play', this.onVideoPlayStateChange);
      video.addEventListener('pause', this.onVideoPlayStateChange);
      video.addEventListener('volumechange', this.onVideoVolumeChange);
      video.addEventListener('timeupdate', this.onVideoTimeUpdate);

      // ช่วยบังคับเล่นวิดีโอต่อในกรณีที่ย้าย DOM แล้วเบราว์เซอร์หยุดวิดีโออัตโนมัติ
      if (!video.paused) {
        try {
          await video.play();
        } catch (err) {
          console.log("Mini PiP auto-play bypassed:", err);
        }
      }

      return true;
    }

    // ฟังก์ชันปิด Mini PiP และคืนวิดีโอกลับตำแหน่งเดิม
    close() {
      if (!this.container || !this.video) return;

      // ลบเหตุการณ์ดักฟัง
      this.video.removeEventListener('play', this.onVideoPlayStateChange);
      this.video.removeEventListener('pause', this.onVideoPlayStateChange);
      this.video.removeEventListener('volumechange', this.onVideoVolumeChange);
      this.video.removeEventListener('timeupdate', this.onVideoTimeUpdate);

      // ทำความสะอาด Helper ลาก/ขยาย
      if (this.dragHelper) {
        this.dragHelper.destroy();
        this.dragHelper = null;
      }
      if (this.resizeHelpers && this.resizeHelpers.length > 0) {
        this.resizeHelpers.forEach(h => h.destroy());
        this.resizeHelpers = [];
      }

      // คืนสไตล์เดิมของวิดีโอ
      for (const [prop, val] of Object.entries(this.originalStyles)) {
        this.video.style[prop] = val;
      }

      // ย้ายวิดีโอกลับที่เดิมใน DOM
      if (this.originalSibling) {
        this.originalParent.insertBefore(this.video, this.originalSibling);
      } else {
        this.originalParent.appendChild(this.video);
      }

      // ลบ Container ออกจากหน้าเว็บ
      this.container.remove();
      this.container = null;
      this.video = null;
      this.originalParent = null;
      this.originalSibling = null;
      this.originalStyles = {};
    }

    // เปิด/ปิดการเล่นวิดีโอ
    togglePlay(e) {
      if (e) e.stopPropagation();
      if (!this.video) return;

      if (this.video.paused) {
        this.video.play().catch(console.error);
      } else {
        this.video.pause();
      }
    }

    // อัปเดตไอคอน Play/Pause
    updatePlayBtnIcon(btn, isPaused) {
      if (isPaused) {
        btn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>`;
      } else {
        btn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>`;
      }
    }

    onVideoPlayStateChange() {
      // อัปเดตหน้าต่าง In-Tab
      const playBtn = document.getElementById('mini-pip-play-btn');
      if (playBtn && this.video) {
        this.updatePlayBtnIcon(playBtn, this.video.paused);
      }
      // อัปเดตหน้าต่างแยก (External)
      if (this.pipWindow && this.pipWindow.document) {
        const extPlayBtn = this.pipWindow.document.getElementById('mini-pip-play-btn');
        if (extPlayBtn && this.video) {
          this.updatePlayBtnIcon(extPlayBtn, this.video.paused);
        }
      }
    }

    // เปิด/ปิดเสียง
    toggleMute(e) {
      if (e) e.stopPropagation();
      if (!this.video) return;

      this.video.muted = !this.video.muted;
    }

    // อัปเดตไอคอน Mute/Unmute
    updateMuteBtnIcon(btn, isMuted) {
      if (isMuted) {
        btn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.21.05-.42.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.03c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/></svg>`;
      } else {
        btn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>`;
      }
    }

    onVideoVolumeChange() {
      // อัปเดตหน้าต่าง In-Tab
      const muteBtn = document.getElementById('mini-pip-mute-btn');
      if (muteBtn && this.video) {
        this.updateMuteBtnIcon(muteBtn, this.video.muted || this.video.volume === 0);
      }
      // อัปเดตหน้าต่างแยก (External)
      if (this.pipWindow && this.pipWindow.document) {
        const extMuteBtn = this.pipWindow.document.getElementById('mini-pip-mute-btn');
        if (extMuteBtn && this.video) {
          this.updateMuteBtnIcon(extMuteBtn, this.video.muted || this.video.volume === 0);
        }
      }
    }

    // ย้อนกลับ 10 วินาที
    seekBackward(e) {
      if (e) e.stopPropagation();
      if (!this.video) return;
      this.video.currentTime = Math.max(0, this.video.currentTime - 10);
    }

    // ไปข้างหน้า 10 วินาที
    seekForward(e) {
      if (e) e.stopPropagation();
      if (!this.video) return;
      this.video.currentTime = Math.min(this.video.duration || 0, this.video.currentTime + 10);
    }

    // ซิงค์การเล่นและแถบเวลา (Timeline)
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

      // 1. อัปเดตหน้าต่าง In-Tab
      const timeline = document.getElementById('mini-pip-timeline');
      const timeDisplay = document.getElementById('mini-pip-time-display');

      if (timeline && !this.isDraggingTimeline) {
        const pct = duration > 0 ? (currentTime / duration) * 100 : 0;
        timeline.value = pct.toString();
      }
      if (timeDisplay) {
        timeDisplay.textContent = timeStr;
      }

      // 2. อัปเดตหน้าต่างแยก (External)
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

    // ควบคุมการเปลี่ยนตำแหน่งเวลาจาก Timeline
    onTimelineInput(e) {
      if (!this.video || !this.video.duration) return;
      const val = parseFloat(e.target.value);
      const time = (val / 100) * this.video.duration;
      this.video.currentTime = time;
    }

    // ฟังก์ชันเปิดหน้าต่างแยก Native Document PiP (ลอยอยู่นอกเบราว์เซอร์ได้)
    async openExternalPip() {
      if (this.pipWindow) {
        this.closeExternalPip();
        return true;
      }

      // หากมีโหมด In-Tab เปิดอยู่ ให้ปิดก่อนเพื่อความเสถียร
      if (this.container) {
        this.close();
      }

      const video = this.findTargetVideo();
      if (!video) {
        alert("ไม่พบวิดีโอที่สามารถย่อขนาดได้ในหน้าเว็บนี้");
        return false;
      }

      this.video = video;

      // บันทึกตำแหน่งและสไตล์เดิมของวิดีโอเอาไว้
      this.originalParent = video.parentNode;
      this.originalSibling = video.nextSibling;
      
      const stylesToSave = ['width', 'height', 'position', 'maxWidth', 'maxHeight', 'objectFit', 'margin', 'padding', 'border', 'borderRadius'];
      stylesToSave.forEach(prop => {
        this.originalStyles[prop] = video.style[prop];
      });

      // ดึงสัดส่วนวิดีโอ
      const rect = video.getBoundingClientRect();
      const currentWidth = Math.max(320, rect.width > 0 ? rect.width : 320);
      const currentHeight = Math.max(180, rect.height > 0 ? rect.height : 180);

      try {
        // เปิดหน้าต่าง Document PiP
        const pipWindow = await window.documentPictureInPicture.requestWindow({
          width: currentWidth,
          height: currentHeight,
        });

        this.pipWindow = pipWindow;

        // จัดการเมื่อปิดหน้าต่าง PiP
        pipWindow.addEventListener("pagehide", () => {
          this.closeExternalPip();
        });

        // คัดลอก CSS Stylesheet จากหน้าหลักไปยังหน้าต่าง PiP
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

        // สร้างโครงสร้างการควบคุม UI ในหน้าต่างแยก (External PiP Window)
        const pipWrapper = pipWindow.document.createElement('div');
        pipWrapper.id = 'mini-pip-container'; // ใช้สไตล์เดียวกันกับ container หลัก
        pipWrapper.style.cssText = 'position: relative; width: 100vw; height: 100vh; display: flex; flex-direction: column; overflow: hidden; border-radius: 0; box-shadow: none;';

        const videoWrapper = pipWindow.document.createElement('div');
        videoWrapper.id = 'mini-pip-video-wrapper';

        // แถบควบคุมด้านบนสำหรับหน้าต่างแยก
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

        // แถบแสดงผลเวลาและแถบการเล่นด้านล่าง (Timeline / Progress)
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

        // ระบบ Hover แสดงผล controls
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

        // ย้ายวิดีโอไปใส่ใน wrapper ของหน้าต่างแยก
        video.style.setProperty('width', '100%', 'important');
        video.style.setProperty('height', '100%', 'important');
        video.style.setProperty('max-width', 'none', 'important');
        video.style.setProperty('max-height', 'none', 'important');
        video.style.setProperty('object-fit', 'contain', 'important');
        video.style.setProperty('position', 'static', 'important');
        
        videoWrapper.appendChild(video);

        // เชื่อม Event Listeners อัปเดตและควบคุม
        video.addEventListener('play', this.onVideoPlayStateChange);
        video.addEventListener('pause', this.onVideoPlayStateChange);
        video.addEventListener('volumechange', this.onVideoVolumeChange);
        video.addEventListener('timeupdate', this.onVideoTimeUpdate);

        // เล่นต่ออัตโนมัติ
        if (!video.paused) {
          video.play().catch(console.error);
        }

        return true;
      } catch (err) {
        console.error("Failed to open Document PiP:", err);
        alert("ไม่สามารถเปิดหน้าต่างแยกได้: " + err.message);
        this.pipWindow = null;
        this.video = null;
        return false;
      }
    }

    // ฟังก์ชันปิดหน้าต่างแยกและส่งวิดีโอกลับตำแหน่งเดิม
    closeExternalPip() {
      if (!this.video) return;

      // ลบเหตุการณ์ดักฟัง
      this.video.removeEventListener('play', this.onVideoPlayStateChange);
      this.video.removeEventListener('pause', this.onVideoPlayStateChange);
      this.video.removeEventListener('volumechange', this.onVideoVolumeChange);
      this.video.removeEventListener('timeupdate', this.onVideoTimeUpdate);

      // คืนสไตล์เดิมของวิดีโอ
      for (const [prop, val] of Object.entries(this.originalStyles)) {
        this.video.style[prop] = val;
      }

      // ย้ายวิดีโอกลับที่เดิมใน DOM
      if (this.originalSibling) {
        this.originalParent.insertBefore(this.video, this.originalSibling);
      } else {
        this.originalParent.appendChild(this.video);
      }

      // ปิดหน้าต่างแยกหากมันยังเปิดอยู่
      if (this.pipWindow) {
        try {
          this.pipWindow.close();
        } catch (e) {}
        this.pipWindow = null;
      }

      this.video = null;
      this.originalParent = null;
      this.originalSibling = null;
      this.originalStyles = {};
    }

    // ฟังก์ชันสลับเป็น Native Document PiP API (ปุ่มลัดจาก In-Tab PiP Header)
    async toggleNativePip(e) {
      if (e) e.stopPropagation();
      // เรียกใช้ openExternalPip ซึ่งจะปิด In-Tab และเปิดหน้าต่างแยกอัตโนมัติ
      await this.openExternalPip();
    }
  }

  // สร้าง Instance หลักสำหรับหน้านี้
  const manager = new MiniPipManager();

  // รับ Message จาก Popup หรือ Background Worker
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === "toggleMiniPiP") {
      if (manager.container) {
        manager.close();
        sendResponse({ status: "closed" });
      } else {
        manager.open().then(success => {
          sendResponse({ status: success ? "opened" : "failed" });
        });
      }
      return true; // อนุญาตการส่ง Response แบบ Asynchronous
    } 
    
    else if (message.action === "toggleExternalPiP") {
      if (manager.pipWindow) {
        manager.closeExternalPip();
        sendResponse({ status: "closed" });
      } else {
        manager.openExternalPip().then(success => {
          sendResponse({ status: success ? "opened" : "failed" });
        });
      }
      return true;
    }
    
    else if (message.action === "checkVideoAvailability") {
      const hasVideo = queryAllVideosDeep(document).length > 0;
      const isIntabActive = manager.container !== null;
      const isExternalActive = manager.pipWindow !== null;
      sendResponse({ hasVideo, isIntabActive, isExternalActive });
    }

    // สำรวจวิดีโอในเฟรมนี้ (ใช้โดย background เพื่อหาเฟรมเป้าหมายในทุก iframe)
    // แต่ละเฟรมจะตอบกลับเองผ่าน chrome.runtime.sendMessage ไม่ใช้ sendResponse
    // เพราะ background กระจายข้อความไปหลายเฟรมพร้อมกัน
    else if (message.action === "probeVideo") {
      const videos = queryAllVideosDeep(document);
      let bestArea = 0;
      videos.forEach((v) => {
        const rect = v.getBoundingClientRect();
        const area = rect.width * rect.height;
        if (area > bestArea) bestArea = area;
      });

      chrome.runtime.sendMessage({
        type: "probeResult",
        reqId: message.reqId,
        data: {
          hasVideo: videos.length > 0,
          bestArea,
          isIntabActive: manager.container !== null,
          isExternalActive: manager.pipWindow !== null,
          isTop: window === window.top
        }
      });
    }
  });

})();
