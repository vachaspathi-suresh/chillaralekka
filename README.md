# 🪙 ChillaraLekka

> **"Lekka thelani dabbulu kalalo kooda raavu... ChillaraLekka lo raasuko bava!"**  
> A trendy, meme-loaded, zero-cost Progressive Web App (PWA) built specifically for roommates & bachelors to split daily expenses, simplify debts, and settle dues with zero drama.

---

## 🚀 Key Features

1. **Smart Debt Simplification (Min Cash Flow Algorithm):**
   - Automatically cancels out multi-way debts to minimize the number of transactions needed across flatmates.
2. **Two-Way Settlement Handshake (No Payment Gateway Needed):**
   - **Payer taps:** *"GPay Chesesa (Mark Paid)"* $\rightarrow$ creates a pending request.
   - **Receiver taps:** *"Avunu, Vachhayi (Confirm)"* $\rightarrow$ triggers festive confetti 🎉 and clears the balance in the ledger.
   - **Receiver direct settle:** If you received cash in person, tap *"Direct Settle"* to clear debt instantly.
3. **WhatsApp "Dabbulu Ivvara Babu" Nudge 📲:**
   - 1-click button that opens WhatsApp with pre-filled hilarious Telugu dialogue + direct UPI link (`upi://pay?pa=...`).
4. **Bachelor Hall of Fame 🏆:**
   - **Daanaveera Soora Karna:** Roommate who swiped the most.
   - **Kanjoos of the Month:** Roommate with the highest pending debt.
5. **Iconic Telugu Expense Categories:**
   - 🛒 **Kirana & Doodh** (Kandi Pappu, Maggi, Bread)
   - 🍗 **Dawat & Biryani** (Single Biryani, Swiggy, Zomato)
   - ⚡ **Owner ki Samarpana** (Current Bill, Wi-Fi, Water)
   - ☕ **Chai & Chillara** (Tapri Snacks, Evening Tea)
   - 🧹 **Room Avasaralu** (Colin, Lizol, Harpic)
   - 🎉 **Mandhu & Chindhu** (Weekend party)
6. **Zero-Cost Architecture & Offline-First:**
   - Works immediately with local storage (no keys needed upfront).
   - Optional **Supabase 100% Free Cloud Sync** for real-time WebSocket syncing across all flatmates' phones.
   - Progressive Web App (PWA): Tap **"Add to Home Screen"** on iOS or Android for a native app experience without App Store fees.

---

## 🛠️ Tech Stack

- **Frontend:** React 19 + TypeScript + Vite
- **Styling:** Tailwind CSS v4 ("Chai & Coin Gold" dark theme)
- **Icons & FX:** Lucide React + Canvas Confetti
- **PWA:** Web App Manifest + Standalone Mobile Support
- **Database (Optional Cloud Sync):** Supabase (PostgreSQL with Realtime)

---

## 🏃 Running Locally

The app is currently running live at:
```bash
http://127.0.0.1:5173/
```

To run manually anytime:
```powershell
npm run dev
```

---

## ☁️ Connecting Supabase (Free Real-time Cloud Sync)

1. Create a free project at [supabase.com](https://supabase.com).
2. Open the **SQL Editor** in your Supabase Dashboard and run the contents of [`supabase_schema.sql`](./supabase_schema.sql).
3. In **ChillaraLekka**, tap the **Cloud / Settings icon** (top-right header) and paste your **Project URL** and **Anon Key**.
4. Tap **"Save & Connect Cloud"** — your housemates are now synced in real time with zero monthly cost!

---

## 📱 How to Install on Roommates' Phones (PWA)

### On Android (Chrome):
1. Open the app URL in Chrome.
2. Tap the 3 dots menu $\rightarrow$ tap **"Install App"** or **"Add to Home Screen"**.

### On iPhone (Safari):
1. Open the app URL in Safari.
2. Tap the **Share** button (box with upward arrow) $\rightarrow$ scroll down and tap **"Add to Home Screen"**.
