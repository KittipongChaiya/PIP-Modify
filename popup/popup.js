// popup.js
//
// Popup สื่อสารกับ background (ตัวประสานงานกลาง) แทนการส่งข้อความตรงไปยัง content script
// เพราะวิดีโออาจอยู่ในเฟรมหลักหรือใน <iframe> background จะเป็นผู้หาเฟรมเป้าหมายให้

document.addEventListener('DOMContentLoaded', () => {
  const statusDot = document.getElementById('status-dot');
  const statusText = document.getElementById('status-text');
  const toggleIntabBtn = document.getElementById('toggle-intab-btn');
  const toggleExternalBtn = document.getElementById('toggle-external-btn');

  const intabBtnText = toggleIntabBtn.querySelector('.btn-text');
  const externalBtnText = toggleExternalBtn.querySelector('.btn-text');

  // ตั้งสถานะ "กำลังทำงาน" และปิดปุ่มชั่วคราว
  function setBusy(text) {
    toggleIntabBtn.disabled = true;
    toggleExternalBtn.disabled = true;
    statusText.textContent = text;
  }

  // อัปเดต UI ตามสถานะที่ได้จาก background
  function updateUIState(state) {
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
    // 3. พร้อมเปิด (สแตนด์บาย)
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
    chrome.runtime.sendMessage({ cmd: 'check' }, (response) => {
      if (chrome.runtime.lastError || !response || !response.ok) {
        statusDot.className = 'status-indicator empty';
        statusText.textContent = 'ไม่สามารถรัน Extension บนหน้าจอนี้ได้';
        toggleIntabBtn.disabled = true;
        toggleExternalBtn.disabled = true;
        return;
      }
      updateUIState(response);
    });
  }

  // คลิกเปิด/ปิด โหมดลอยในแท็บ
  toggleIntabBtn.addEventListener('click', () => {
    setBusy('กำลังส่งคำสั่ง...');
    chrome.runtime.sendMessage({ cmd: 'toggleIntab' }, (response) => {
      if (chrome.runtime.lastError || !response) {
        statusText.textContent = 'เกิดข้อผิดพลาดในการติดต่อหน้าเว็บ';
      }
      refresh();
    });
  });

  // คลิกเปิด/ปิด โหมดหน้าต่างแยกนอกแอป
  toggleExternalBtn.addEventListener('click', () => {
    setBusy('กำลังส่งคำสั่ง...');
    chrome.runtime.sendMessage({ cmd: 'toggleExternal' }, (response) => {
      if (chrome.runtime.lastError || !response) {
        statusText.textContent = 'เกิดข้อผิดพลาดในการติดต่อหน้าเว็บ';
      }
      refresh();
    });
  });

  refresh();
});
