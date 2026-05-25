// background.js

chrome.commands.onCommand.addListener((command) => {
  if (command === "toggle-mini-pip") {
    // ดึงข้อมูล Active Tab ในหน้าต่างปัจจุบัน
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0] && tabs[0].id) {
        chrome.tabs.sendMessage(tabs[0].id, { action: "toggleMiniPiP" }, (response) => {
          // หากไม่มีการตอบกลับหรือเกิดข้อผิดพลาดจากการที่เนื้อหาเว็บไม่มี Content Script (เช่น หน้าการตั้งค่าของ Chrome)
          if (chrome.runtime.lastError) {
            console.log("Mini PiP: Cannot communicate with the tab. Make sure you are on a webpage that supports extensions.");
          }
        });
      }
    });
  }
});
