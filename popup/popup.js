// popup.js
//
// Popup สื่อสารกับ background (ตัวประสานงานกลาง)
// พร้อมระบบตรวจจับสถานะและอัปเดต UI แบบเรียลไทม์

document.addEventListener('DOMContentLoaded', () => {
  const statusDot = document.getElementById('status-dot');
  const statusText = document.getElementById('status-text');
  const toggleIntabBtn = document.getElementById('toggle-intab-btn');
  const toggleExternalBtn = document.getElementById('toggle-external-btn');

  const intabBtnText = toggleIntabBtn.querySelector('.btn-text');
  const externalBtnText = toggleExternalBtn.querySelector('.btn-text');

  let isRequestPending = false;

  // ตั้งสถานะ "กำลังทำงาน" และปิดปุ่มชั่วคราว
  function setBusy(text) {
    isRequestPending = true;
    toggleIntabBtn.disabled = true;
    toggleExternalBtn.disabled = true;
    statusText.textContent = text;
  }

  // อัปเดต UI ตามสถานะที่ได้จาก background
  function updateUIState(state) {
    isRequestPending = false;
    const { hasVideo, isIntabActive, isExternalActive, location } = state;

    if (!hasVideo) {
      statusDot.className = 'status-indicator empty';
      statusText.textContent = 'ไม่พบวิดีโอในหน้าเว็บนี้';
      toggleIntabBtn.disabled = true;
      toggleExternalBtn.disabled = true;
      intabBtnText.textContent = 'เปิดโหมดลอยในแท็บ (ย่อได้ 50px)';
      externalBtnText.textContent = 'เปิดหน้าต่างแยก (ลอยนอกแอป)';
      toggleIntabBtn.classList.remove('active-state');
      toggleExternalBtn.classList.remove('active-state');
      return;
    }

    statusDot.className = 'status-indicator ready';
    statusText.textContent =
      location === 'iframe'
        ? 'พบวิดีโอ (ฝังในเฟรม) พร้อมเปิดใช้งาน'
        : 'พบวิดีโอ พร้อมเปิดใช้งาน';

    // 1. โหมด In-Tab กำลังทำงาน
    if (isIntabActive) {
      statusDot.className = 'status-indicator active';
      statusText.textContent = 'Mini PiP (ในแท็บ) กำลังทำงาน';
      toggleIntabBtn.disabled = false;
      toggleExternalBtn.disabled = true;
      intabBtnText.textContent = 'ปิดโหมดลอยในแท็บ';
      externalBtnText.textContent = 'เปิดหน้าต่างแยก (ลอยนอกแอป)';
      toggleIntabBtn.classList.add('active-state');
      toggleExternalBtn.classList.remove('active-state');
    }
    // 2. โหมดหน้าต่างแยกกำลังทำงาน
    else if (isExternalActive) {
      statusDot.className = 'status-indicator active';
      statusText.textContent = 'หน้าต่างแยก (ลอยนอกแอป) กำลังทำงาน';
      toggleIntabBtn.disabled = true;
      toggleExternalBtn.disabled = false;
      intabBtnText.textContent = 'เปิดโหมดลอยในแท็บ (ย่อได้ 50px)';
      externalBtnText.textContent = 'ปิดหน้าต่างแยก';
      toggleIntabBtn.classList.remove('active-state');
      toggleExternalBtn.classList.add('active-state');
    }
    // 3. สแตนด์บาย พร้อมเปิดใช้งาน
    else {
      toggleIntabBtn.disabled = false;
      toggleExternalBtn.disabled = false;
      intabBtnText.textContent = 'เปิดโหมดลอยในแท็บ (ย่อได้ 50px)';
      externalBtnText.textContent = 'เปิดหน้าต่างแยก (ลอยนอกแอป)';
      toggleIntabBtn.classList.remove('active-state');
      toggleExternalBtn.classList.remove('active-state');
    }
  }

  // สอบถามสถานะปัจจุบันจาก background
  function refresh() {
    if (isRequestPending) return;
    
    try {
      chrome.runtime.sendMessage({ cmd: 'check' }, (response) => {
        if (chrome.runtime.lastError || !response || !response.ok) {
          statusDot.className = 'status-indicator empty';
          statusText.textContent = 'ไม่พบวิดีโอ หรือหน้าเว็บระบบที่ไม่รองรับ';
          toggleIntabBtn.disabled = true;
          toggleExternalBtn.disabled = true;
          return;
        }
        updateUIState(response);
      });
    } catch (e) {
      statusDot.className = 'status-indicator empty';
      statusText.textContent = 'เกิดข้อผิดพลาดในการเชื่อมต่อ';
    }
  }

  // คลิกเปิด/ปิด โหมดลอยในแท็บ
  toggleIntabBtn.addEventListener('click', () => {
    setBusy('กำลังส่งคำสั่ง...');
    chrome.runtime.sendMessage({ cmd: 'toggleIntab' }, (response) => {
      if (chrome.runtime.lastError || !response || response.status === 'failed') {
        statusText.textContent = 'ไม่สามารถเปิดโหมดในแท็บบนวิดีโอนี้ได้';
        setTimeout(refresh, 1000);
      } else {
        setTimeout(refresh, 200);
      }
    });
  });

  // คลิกเปิด/ปิด โหมดหน้าต่างแยกนอกแอป
  toggleExternalBtn.addEventListener('click', () => {
    setBusy('กำลังส่งคำสั่ง...');
    chrome.runtime.sendMessage({ cmd: 'toggleExternal' }, (response) => {
      if (chrome.runtime.lastError || !response || response.status === 'failed') {
        statusText.textContent = 'ไม่สามารถเปิดหน้าต่างแยกบนวิดีโอนี้ได้';
        setTimeout(refresh, 1000);
      } else {
        setTimeout(refresh, 200);
      }
    });
  });

  // เรียกตรวจสอบทันทีเมื่อเปิด popup
  refresh();
});
