// background.js
//
// ตัวประสานงานกลาง (Orchestrator):
// ทำหน้าที่ตรวจสอบแท็บและเฟรมทั้งหมด (รวมถึงใน <iframe> และ Shadow DOM)
// ทำการ Auto-Inject Content Script หากยังไม่ได้ทำงาน และส่งคำสั่งควบคุม PiP ไปยังเฟรมเป้าหมาย

/**
 * ส่งข้อความไปยังเฟรมที่ระบุอย่างปลอดภัย
 * @param {number} tabId
 * @param {number} frameId
 * @param {object} message
 * @returns {Promise<any>}
 */
function sendToFrame(tabId, frameId, message) {
  return new Promise((resolve) => {
    try {
      chrome.tabs.sendMessage(tabId, message, { frameId }, (response) => {
        if (chrome.runtime.lastError) {
          resolve(null);
        } else {
          resolve(response);
        }
      });
    } catch (e) {
      resolve(null);
    }
  });
}

/**
 * ตรวจสอบและ Inject Content Script หากยังไม่ได้ทำงานในแท็บ
 * @param {number} tabId
 * @returns {Promise<boolean>}
 */
async function ensureContentScriptInjected(tabId) {
  try {
    const isReady = await sendToFrame(tabId, 0, { action: "ping" });
    if (isReady && isReady.status === "pong") {
      return true;
    }

    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      files: ["scripts/content.js"]
    });
    return true;
  } catch (err) {
    // หน้าระบบ เช่น chrome:// หรือ edge:// จะไม่สามารถ inject ได้
    return false;
  }
}

/**
 * สำรวจทุกเฟรมในแท็บเพื่อหาวิดีโอ (รวมถึงใน iframe)
 * @param {number} tabId
 * @returns {Promise<Array>}
 */
function probeFrames(tabId) {
  return new Promise((resolve) => {
    const reqId = `${Date.now()}-${Math.random()}`;
    const collected = [];
    let isResolved = false;

    const cleanupAndResolve = () => {
      if (isResolved) return;
      isResolved = true;
      try {
        chrome.runtime.onMessage.removeListener(onMsg);
      } catch (e) {}
      resolve(collected);
    };

    const onMsg = (msg, sender) => {
      if (
        msg &&
        msg.type === "probeResult" &&
        msg.reqId === reqId &&
        sender.tab &&
        sender.tab.id === tabId
      ) {
        collected.push({ frameId: sender.frameId, ...msg.data });
        // ถ้าเจอวิดีโอกำลังเล่นใน Top Frame อยู่แล้ว ให้เสร็จสิ้นเร็วยิ่งขึ้น
        if (sender.frameId === 0 && msg.data && msg.data.isPlaying) {
          setTimeout(cleanupAndResolve, 50);
        }
      }
    };

    chrome.runtime.onMessage.addListener(onMsg);

    try {
      chrome.tabs.sendMessage(tabId, { action: "probeVideo", reqId }, () => {
        void chrome.runtime.lastError;
      });
    } catch (e) {
      cleanupAndResolve();
      return;
    }

    // Dynamic timeout ป้องกันกรณีบางเฟรมโหลดช้า
    setTimeout(cleanupAndResolve, 400);
  });
}

/**
 * สรุปผลการสำรวจ: เลือกเฟรมเป้าหมายที่ดีที่สุด
 * ลำดับความสำคัญ: วิดีโอที่กำลังเล่น > เฟรมหลักที่มีวิดีโอ > iframe ที่มีขนาดวิดีโอใหญ่สุด
 * @param {Array} frames
 * @returns {object}
 */
function summarizeFrames(frames) {
  const withVideo = frames.filter((f) => f && f.hasVideo);
  const playingFrames = withVideo.filter((f) => f.isPlaying);
  const topFrame = frames.find((f) => f && f.frameId === 0);

  let location = null;
  let targetFrameId = null;

  if (playingFrames.length > 0) {
    // ให้ความสำคัญกับเฟรมที่กำลังเล่นอยู่ก่อน
    const topPlaying = playingFrames.find((f) => f.frameId === 0);
    if (topPlaying) {
      location = "top";
      targetFrameId = 0;
    } else {
      const sortedPlaying = [...playingFrames].sort((a, b) => b.bestArea - a.bestArea);
      location = "iframe";
      targetFrameId = sortedPlaying[0].frameId;
    }
  } else if (withVideo.length > 0) {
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
    isIntabActive: frames.some((f) => f && f.isIntabActive),
    isExternalActive: frames.some((f) => f && f.isExternalActive)
  };
}

/**
 * ดึง tabId ของแท็บที่กำลังใช้งานอยู่
 * @returns {Promise<number|null>}
 */
async function getActiveTabId() {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    return tabs[0] && tabs[0].id ? tabs[0].id : null;
  } catch (e) {
    return null;
  }
}

/**
 * สั่งสลับโหมด PiP ไปยังเฟรมที่มีวิดีโอ
 * @param {number} tabId
 * @param {string} action
 * @returns {Promise<object>}
 */
async function orchestrateToggle(tabId, action) {
  await ensureContentScriptInjected(tabId);
  const frames = await probeFrames(tabId);
  const summary = summarizeFrames(frames);

  if (!summary.hasVideo) {
    return { status: "failed", reason: "no-video", ...summary };
  }

  const response = await sendToFrame(tabId, summary.targetFrameId, { action });
  return {
    status: response ? response.status : "failed",
    location: summary.location,
    targetFrameId: summary.targetFrameId,
    mode: response ? response.mode : null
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
  if (!message || !message.cmd) return false;

  if (message.cmd === "check") {
    getActiveTabId().then(async (tabId) => {
      if (!tabId) {
        sendResponse({ ok: false });
        return;
      }
      await ensureContentScriptInjected(tabId);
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
