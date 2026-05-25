// popup.js

document.addEventListener('DOMContentLoaded', () => {
  const statusDot = document.getElementById('status-dot');
  const statusText = document.getElementById('status-text');
  const toggleIntabBtn = document.getElementById('toggle-intab-btn');
  const toggleExternalBtn = document.getElementById('toggle-external-btn');
  
  const intabBtnText = toggleIntabBtn.querySelector('.btn-text');
  const externalBtnText = toggleExternalBtn.querySelector('.btn-text');

  let activeTabId = null;

  // ฟังก์ชันอัปเดตสถานะ UI
  function updateUIState(hasVideo, isIntabActive, isExternalActive) {
    if (!hasVideo) {
      statusDot.className = 'status-indicator empty';
      statusText.textContent = 'ไม่พบวิดีโอในหน้าเว็บนี้';
      toggleIntabBtn.disabled = true;
      toggleExternalBtn.disabled = true;
      
      intabBtnText.textContent = 'เปิดโหมดลอยในแท็บ (ย่อได้ 50px)';
      externalBtnText.textContent = 'เปิดหน้าต่างแยก (ลอยนอกแอป)';
      
      toggleIntabBtn.classList.remove('active-state');
      toggleExternalBtn.classList.remove('active-state');
    } else {
      statusDot.className = 'status-indicator ready';
      statusText.textContent = 'พบวิดีโอ พร้อมเปิดใช้งาน';

      // 1. จัดการโหมด In-Tab Active
      if (isIntabActive) {
        statusDot.className = 'status-indicator active';
        statusText.textContent = 'Mini PiP (ในแท็บ) กำลังทำงาน';
        
        toggleIntabBtn.disabled = false;
        toggleExternalBtn.disabled = true; // ปิดปุ่มโหมดอื่นขณะโหมดนี้เปิดอยู่
        
        intabBtnText.textContent = 'ปิดโหมดลอยในแท็บ';
        toggleIntabBtn.classList.add('active-state');
      } 
      // 2. จัดการโหมด External Active
      else if (isExternalActive) {
        statusDot.className = 'status-indicator active';
        statusText.textContent = 'หน้าต่างแยก (ลอยนอกแอป) กำลังทำงาน';
        
        toggleIntabBtn.disabled = true; // ปิดปุ่มโหมดอื่นขณะโหมดนี้เปิดอยู่
        toggleExternalBtn.disabled = false;
        
        externalBtnText.textContent = 'ปิดหน้าต่างแยก';
        toggleExternalBtn.classList.add('active-state');
      } 
      // 3. จัดการสถานะพร้อมเปิด (แสตนด์บาย)
      else {
        toggleIntabBtn.disabled = false;
        toggleExternalBtn.disabled = false;
        
        intabBtnText.textContent = 'เปิดโหมดลอยในแท็บ (ย่อได้ 50px)';
        externalBtnText.textContent = 'เปิดหน้าต่างแยก (ลอยนอกแอป)';
        
        toggleIntabBtn.classList.remove('active-state');
        toggleExternalBtn.classList.remove('active-state');
      }
    }
  }

  // ดึงข้อมูล Active Tab ในหน้าต่างปัจจุบัน
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0] && tabs[0].id) {
      activeTabId = tabs[0].id;
      
      // ดักสอบถามสถานะ
      chrome.tabs.sendMessage(activeTabId, { action: "checkVideoAvailability" }, (response) => {
        if (chrome.runtime.lastError) {
          statusDot.className = 'status-indicator empty';
          statusText.textContent = 'ไม่สามารถรัน Extension บนหน้าจอนี้ได้';
          toggleIntabBtn.disabled = true;
          toggleExternalBtn.disabled = true;
          return;
        }

        if (response) {
          updateUIState(response.hasVideo, response.isIntabActive, response.isExternalActive);
        }
      });
    }
  });

  // คลิกเปิด/ปิด โหมดลอยในแท็บ
  toggleIntabBtn.addEventListener('click', () => {
    if (!activeTabId) return;

    toggleIntabBtn.disabled = true;
    toggleExternalBtn.disabled = true;
    statusText.textContent = 'กำลังส่งคำสั่ง...';

    chrome.tabs.sendMessage(activeTabId, { action: "toggleMiniPiP" }, (response) => {
      if (chrome.runtime.lastError) {
        statusText.textContent = 'เกิดข้อผิดพลาดในการติดต่อหน้าเว็บ';
        return;
      }

      if (response) {
        if (response.status === 'opened') {
          updateUIState(true, true, false);
        } else {
          updateUIState(true, false, false);
        }
      }
    });
  });

  // คลิกเปิด/ปิด โหมดหน้าต่างแยกนอกแอป
  toggleExternalBtn.addEventListener('click', () => {
    if (!activeTabId) return;

    toggleIntabBtn.disabled = true;
    toggleExternalBtn.disabled = true;
    statusText.textContent = 'กำลังส่งคำสั่ง...';

    chrome.tabs.sendMessage(activeTabId, { action: "toggleExternalPiP" }, (response) => {
      if (chrome.runtime.lastError) {
        statusText.textContent = 'เกิดข้อผิดพลาดในการติดต่อหน้าเว็บ';
        return;
      }

      if (response) {
        if (response.status === 'opened') {
          updateUIState(true, false, true);
        } else {
          updateUIState(true, false, false);
        }
      }
    });
  });
});
