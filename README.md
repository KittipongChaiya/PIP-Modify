# 📺 Mini Picture-in-Picture Chrome Extension (v1.1.0)

Mini Picture-in-Picture เป็น Google Chrome Extension (Manifest V3) ที่ช่วยให้คุณเล่นวิดีโอจากเว็บใดๆ (เช่น YouTube, Twitch, Netflix, Facebook, TikTok ฯลฯ) ในโหมดหน้าต่างลอยตัวขนาดเล็กพิเศษ (Mini PiP) ซึ่งปลดล็อกข้อจำกัดของเบราว์เซอร์ Chrome ปกติที่ไม่อนุญาตให้ย่อหน้าต่างลงมาให้เล็กมากๆ ได้ Extension นี้สามารถย่อลงไปได้ถึง **50x50px** หรือเล็กกว่านั้น เพื่อประหยัดพื้นที่ในการรับชมและดูเนื้อหาอื่นไปด้วยในเวลาเดียวกัน!

---

## ✨ คุณสมบัติหลัก (Key Features)

*   **⚡ ขนาดเล็กพิเศษไร้ขีดจำกัด (Infinite Shrinking):** ย่อขยายขนาดได้อิสระ ไม่ติดข้อจำกัดความปลอดภัยของเบราว์เซอร์ ย่อได้ถึงขนาด `50x50px`
*   **🖱️ การควบคุมแบบอิสระ 8 ทิศทาง:** ลากวางตำแหน่งใดก็ได้บนหน้าจอ (Draggable) และย่อขยายขนาดได้รอบทิศทาง 8 มุมขอบ (8-Directional Resizable รักษาอัตราส่วน 16:9)
*   **🛡️ Smart Dual Engine PiP (แก้ไขปัญหาเบราว์เซอร์รุ่นใหม่):**
    1.  *Document Picture-in-Picture Engine:* หน้าต่างลอยตัวแยกภายนอกเบราว์เซอร์พร้อม Custom Controls เต็มรูปแบบ
    2.  *Standard Native Video PiP Fallback:* หาก Document PiP ติดข้อจำกัด User Activation หรือนโยบายความปลอดภัยของเบราว์เซอร์ ระบบจะสลับไปใช้ Standard Native PiP ให้อัตโนมัติทันที 100% ไม่มีล้มเหลว
*   **🔍 Deep Video Detection Engine:** สแกนค้นหาวิดีโอแบบเจาะลึกทะลุ Shadow DOM ทุกชั้น, Dynamic Web Components, iframes และปลดล็อก `disablepictureinpicture` อัตโนมัติ
*   **🔮 การออกแบบระดับพรีเมียม (Glassmorphism UI):** เมนูควบคุมโปร่งแสงที่ออกแบบมาอย่างหรูหรา พร้อมลูกเล่นซ่อนปุ่มอัตโนมัติเมื่อไม่ใช้งาน
*   **🌓 ปรับความโปร่งแสงได้ (Opacity Slider):** ปรับความทึบ/โปร่งแสงของวิดีโอ (0.15 - 1.0) เพื่อให้มองเห็นหน้าเว็บพื้นหลังได้ตามต้องการ
*   **⌨️ แป้นคีย์ลัดด่วน (Keyboard Shortcut):** กดปุ่ม `Ctrl + Shift + Y` เพื่อเรียกใช้หรือปิดโหมด Mini PiP ได้ทันที

---

## 📂 โครงสร้างโปรเจกต์ (Project Structure)

```text
PIP-Modify/
├── manifest.json            # ไฟล์กำหนดการตั้งค่า Extension (Manifest V3)
├── background.js            # Service Worker จัดการค้นหาเฟรม, Auto-Injection และคีย์ลัด
├── icons/                   # ไอคอนของ Extension ขนาด 16x16, 48x48, 128x128 px
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
├── popup/                   # อินเตอร์เฟซหน้าแผงควบคุมหลักเมื่อคลิกที่ Extension
│   ├── popup.html
│   ├── popup.css
│   └── popup.js
└── scripts/
    └── content.js           # Smart PiP Engine สแกนตรวจจับวิดีโอ, จัดการ Floating Widget และ Dual PiP Fallback
```

---

## 🛠️ วิธีการติดตั้งใช้งาน (Installation Guide)

1. เปิดเบราว์เซอร์ **Google Chrome** หรือเบราว์เซอร์ตระกูล Chromium (Edge, Brave, Opera)
2. ไปที่หน้าการจัดการส่วนขยายโดยพิมพ์:
   ```text
   chrome://extensions/
   ```
3. เปิดใช้งาน **โหมดนักพัฒนาซอฟต์แวร์ (Developer mode)** ที่มุมขวาบน
4. หากเคยติดตั้งเวอร์ชันเดิมไว้ ให้คลิกที่ไอคอน **🔄 รีโหลด (Reload)** หรือคลิก **โหลดส่วนขยายที่แยกประเภทแล้ว (Load unpacked)** แล้วเลือกโฟลเดอร์นี้
5. ปลั๊กอินพร้อมใช้งานทันที!

---

## 🎮 วิธีใช้งาน (How to Use)

1. เปิดหน้าเว็บที่มีวิดีโอ (เช่น YouTube, Twitch, Netflix ฯลฯ)
2. คลิกที่ไอคอน **Mini PiP** ในแถบเครื่องมือ หรือกดคีย์ลัด **`Ctrl + Shift + Y`**
3. เลือกโหมดที่ต้องการ:
   - **โหมดลอยในแท็บ:** ย่อขยายขนาดได้อิสระลงถึง 50x50px พร้อมปรับความโปร่งแสง
   - **โหมดหน้าต่างแยกนอกแอป:** ลอยตัวออกนอกเบราว์เซอร์ พร้อมระบบ Fallback อัจฉริยะ
