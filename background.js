// background.js
//
// ตัวประสานงานกลาง (Orchestrator):
// เนื่องจาก content script ถูกฉีดเข้าไปในทุกเฟรม (all_frames) วิดีโออาจอยู่ในเฟรมหลัก
// หรือใน <iframe> ก็ได้ ไฟล์นี้ทำหน้าที่สำรวจทุกเฟรมเพื่อหาเฟรมที่มีวิดีโอที่เหมาะสมที่สุด
// แล้วส่งคำสั่งเปิด/ปิด Mini PiP ไปยังเฟรมนั้นโดยเฉพาะ

// ===== ส่งข้อความไปยังเฟรมที่ระบุ (คืนค่า null หากติดต่อไม่ได้) =====
function sendToFrame(tabId, frameId, message) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, message, { frameId }, (response) => {
      if (chrome.runtime.lastError) {
        resolve(null);
      } else {
        resolve(response);
      }
    });
  });
}

// ===== สำรวจทุกเฟรมในแท็บเพื่อหาวิดีโอ (รวมถึงใน iframe) =====
// กระจายข้อความไปทุกเฟรมพร้อมกัน แต่ละเฟรมตอบกลับเองผ่าน runtime.sendMessage
// (ใช้วิธี collect-with-timeout เพราะ sendResponse แบบ broadcast จะได้คำตอบแค่เฟรมเดียว)
function probeFrames(tabId) {
  return new Promise((resolve) => {
    const reqId = `${Date.now()}-${Math.random()}`;
    const collected = [];

    const onMsg = (msg, sender) => {
      if (
        msg &&
        msg.type === "probeResult" &&
        msg.reqId === reqId &&
        sender.tab &&
        sender.tab.id === tabId
      ) {
        collected.push({ frameId: sender.frameId, ...msg.data });
      }
    };

    chrome.runtime.onMessage.addListener(onMsg);

    chrome.tabs.sendMessage(tabId, { action: "probeVideo", reqId }, () => {
      void chrome.runtime.lastError; // เฟรมบางอันอาจไม่มี listener — ไม่เป็นไร
    });

    // ให้เวลาทุกเฟรมตอบกลับ แล้วจึงสรุปผล
    setTimeout(() => {
      chrome.runtime.onMessage.removeListener(onMsg);
      resolve(collected);
    }, 250);
  });
}

// ===== สรุปผลการสำรวจ: เลือกเฟรมเป้าหมายที่ดีที่สุด =====
// ลำดับความสำคัญ: เฟรมหลัก (frameId 0) ที่มีวิดีโอ > iframe ที่มีวิดีโอใหญ่สุด
function summarizeFrames(frames) {
  const withVideo = frames.filter((f) => f.hasVideo);
  const topFrame = frames.find((f) => f.frameId === 0);

  let location = null;
  let targetFrameId = null;

  if (withVideo.length > 0) {
    if (topFrame && topFrame.hasVideo) {
      location = "top";
      targetFrameId = 0;
    } else {
      const sorted = [...withVideo].sort((a, b) => b.bestArea - a.bestArea);
      location = "iframe";
      targetFrameId = sorted[0].frameId;
    }
  }

  return {
    hasVideo: withVideo.length > 0,
    location,
    targetFrameId,
    isIntabActive: frames.some((f) => f.isIntabActive),
    isExternalActive: frames.some((f) => f.isExternalActive)
  };
}

// ===== ดึง tabId ของแท็บที่กำลังใช้งานอยู่ =====
async function getActiveTabId() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0] && tabs[0].id ? tabs[0].id : null;
}

// ===== สั่งสลับโหมด PiP ไปยังเฟรมที่มีวิดีโอ =====
async function orchestrateToggle(tabId, action) {
  const frames = await probeFrames(tabId);
  const summary = summarizeFrames(frames);

  if (!summary.hasVideo) {
    return { status: "failed", reason: "no-video", ...summary };
  }

  const response = await sendToFrame(tabId, summary.targetFrameId, { action });
  return {
    status: response ? response.status : "failed",
    location: summary.location,
    targetFrameId: summary.targetFrameId
  };
}

// ===== คีย์ลัดจากแป้นพิมพ์ (Ctrl+Shift+Y) =====
chrome.commands.onCommand.addListener((command) => {
  if (command === "toggle-mini-pip") {
    getActiveTabId().then((tabId) => {
      if (tabId) {
        orchestrateToggle(tabId, "toggleMiniPiP");
      }
    });
  }
});

// ===== รับคำสั่งจาก Popup =====
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.cmd) return false; // ปล่อยข้อความ probeResult ผ่านไป

  if (message.cmd === "check") {
    getActiveTabId().then(async (tabId) => {
      if (!tabId) {
        sendResponse({ ok: false });
        return;
      }
      const frames = await probeFrames(tabId);
      sendResponse({ ok: true, ...summarizeFrames(frames) });
    });
    return true;
  }

  if (message.cmd === "toggleIntab") {
    getActiveTabId().then(async (tabId) => {
      if (!tabId) {
        sendResponse({ status: "failed" });
        return;
      }
      sendResponse(await orchestrateToggle(tabId, "toggleMiniPiP"));
    });
    return true;
  }

  if (message.cmd === "toggleExternal") {
    getActiveTabId().then(async (tabId) => {
      if (!tabId) {
        sendResponse({ status: "failed" });
        return;
      }
      sendResponse(await orchestrateToggle(tabId, "toggleExternalPiP"));
    });
    return true;
  }

  return false;
});
