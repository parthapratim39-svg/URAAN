import React, { useState, useEffect, useMemo, useRef } from 'react';

// ============================================================================
// VERSIONED LOCALSTORAGE KEYS & SAFE HELPERS
// ============================================================================
const KEYS = {
  PACKAGES: "uraan_v4_packages",
  BOOKINGS: "uraan_v4_bookings",
  CUSTOMERS: "uraan_v4_customers",
  RETAILERS: "uraan_v4_retailers",
  CUSTOM_REQUESTS: "uraan_v4_custom_requests",
  FIREBASE_CONFIG: "uraan_v4_firebase_config",
  ABOUT_PROFILE: "uraan_v4_about_profile",
  NOTES: "uraan_v4_notes",
  ADMINS: "uraan_v4_admins",
  HERO_SLIDES: "uraan_v4_hero_slides",
  HERO_SETTINGS: "uraan_v4_hero_settings",
  CUSTOMER_SESSION: "uraan_v4_customer_session",
  RETAILER_SESSION: "uraan_v4_retailer_session",
  ADMIN_SESSION: "uraan_v4_admin_session"
};

const DEFAULT_ADMIN_INVITE_CODE = "URAAN-ADMIN-2026";

function loadJson(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch (e) {
    return fallback;
  }
}

function saveJson(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    // Ignore storage quota errors gracefully
  }
}

function loadString(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? raw : fallback;
  } catch (e) {
    return fallback;
  }
}

function saveString(key, value) {
  try {
    if (value) {
      window.localStorage.setItem(key, value);
    } else {
      window.localStorage.removeItem(key);
    }
  } catch (e) {
    // Ignore storage quota errors gracefully
  }
}

function escapeHtml(str) {
  return String(str === null || str === undefined ? "" : str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatINR(num) {
  const n = Math.round(Number(num) || 0);
  try {
    return "₹" + n.toLocaleString("en-IN");
  } catch (e) {
    return "₹" + String(n);
  }
}

function getTodayDate() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function generateBookingCode() {
  return `URN-2026-${Math.floor(1000 + Math.random() * 9000)}`;
}

function generateRequestId() {
  return `PLN-2026-${Math.floor(1000 + Math.random() * 9000)}`;
}

function generateInvoiceNo(bookingCode) {
  const suffix = String(bookingCode || "0000").replace(/[^0-9A-Za-z]/g, "").slice(-4);
  return `INV-2026-${suffix || "1001"}`;
}

function generateOtp() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function calcDaysNights(startDate, endDate) {
  if (!startDate || !endDate) return null;
  const s = new Date(startDate);
  const e = new Date(endDate);
  const diffMs = e.getTime() - s.getTime();
  if (isNaN(diffMs) || diffMs < 0) return null;
  const nights = Math.round(diffMs / (1000 * 60 * 60 * 24));
  const days = nights + 1;
  return { nights, days, label: `${nights}N / ${days}D` };
}

function calcPackagePricing(mrp, discountPercent, guests) {
  const g = Math.max(1, Number(guests) || 1);
  const unitMrp = Math.max(0, Number(mrp) || 0);
  const discPct = Math.min(80, Math.max(0, Number(discountPercent) || 0));
  const baseMrpTotal = Math.round(unitMrp * g);
  const discountAmount = Math.round((baseMrpTotal * discPct) / 100);
  const taxableAmount = Math.max(0, baseMrpTotal - discountAmount);
  const cgstAmount = Math.round(taxableAmount * 0.025);
  const sgstAmount = Math.round(taxableAmount * 0.025);
  const gstAmount = cgstAmount + sgstAmount;
  const totalAmount = taxableAmount + gstAmount;
  const unitFinal = Math.round(unitMrp * (1 - discPct / 100));
  return {
    unitMrp,
    unitFinal,
    discPct,
    baseMrpTotal,
    discountAmount,
    taxableAmount,
    cgstAmount,
    sgstAmount,
    gstAmount,
    totalAmount
  };
}

function calcPlanPricing(baseCost, discountType, discountValue, gstRate) {
  const base = Math.max(0, Number(baseCost) || 0);
  const dType = discountType === "flat" ? "flat" : "percent";
  const dVal = Math.max(0, Number(discountValue) || 0);
  const rawDiscount = dType === "percent" ? (base * Math.min(80, dVal)) / 100 : dVal;
  const discountAmount = Math.min(base, Math.round(rawDiscount));
  const taxableValue = Math.max(0, base - discountAmount);
  const gRate = Math.max(0, Math.min(28, Number(gstRate) || 0));
  const gstAmount = Math.round((taxableValue * gRate) / 100);
  const cgstAmount = Math.round(gstAmount / 2);
  const sgstAmount = gstAmount - cgstAmount;
  const grandTotal = taxableValue + gstAmount;
  return {
    baseCost: base,
    discountType: dType,
    discountValue: dVal,
    discountAmount,
    taxableValue,
    gstRate: gRate,
    cgstAmount,
    sgstAmount,
    gstAmount,
    grandTotal
  };
}

function compressImageFile(file, maxWidth, quality) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error("No file selected."));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("File read failed."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file."));
      img.onload = () => {
        const wLimit = maxWidth || 640;
        const scale = img.width > wLimit ? wLimit / img.width : 1;
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", quality || 0.65));
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

function compressHeroImage(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error("No file selected."));
      return;
    }
    const validType = /^image\/(jpeg|png|webp)$/i.test(file.type || "");
    if (!validType) {
      reject(new Error("Only JPG, PNG, or WebP images are supported."));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("File read failed."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file."));
      img.onload = () => {
        const renderAt = (maxW, q) => {
          const scale = img.width > maxW ? maxW / img.width : 1;
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#0e4f58";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          return canvas.toDataURL("image/jpeg", q);
        };
        let dataUrl = renderAt(1280, 0.72);
        let sizeKB = Math.round((dataUrl.length * 0.75) / 1024);
        if (sizeKB > 350) {
          dataUrl = renderAt(1024, 0.62);
          sizeKB = Math.round((dataUrl.length * 0.75) / 1024);
        }
        resolve({ dataUrl, sizeKB });
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

function processLogoFile(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error("No file selected."));
      return;
    }
    const isSvg = file.type === "image/svg+xml" || /\.svg$/i.test(file.name || "");
    if (isSvg) {
      if (file.size > 60 * 1024) {
        reject(new Error("SVG logo must be under 60 KB. Please optimize it or use PNG/WebP."));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read SVG file."));
      reader.onload = () => resolve(String(reader.result || ""));
      reader.readAsDataURL(file);
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error("File read failed."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file."));
      img.onload = () => {
        const maxDim = 320;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);

        const isTransparent = file.type === "image/png" || file.type === "image/webp";
        let out = isTransparent ? canvas.toDataURL("image/png") : canvas.toDataURL("image/jpeg", 0.85);
        if (out.length > 220000) {
          const webpTry = canvas.toDataURL("image/webp", 0.85);
          if (webpTry && webpTry.startsWith("data:image/webp") && webpTry.length <= 220000) {
            out = webpTry;
          } else {
            const bgCanvas = document.createElement("canvas");
            bgCanvas.width = w;
            bgCanvas.height = h;
            const bgCtx = bgCanvas.getContext("2d");
            bgCtx.fillStyle = "#ffffff";
            bgCtx.fillRect(0, 0, w, h);
            bgCtx.drawImage(img, 0, 0, w, h);
            out = bgCanvas.toDataURL("image/jpeg", 0.82);
          }
        }
        resolve(out);
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

// ============================================================================
// FIRESTORE REST API ENCODERS / DECODERS & HELPERS
// ============================================================================
function encodeFsValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === "boolean") return { booleanValue: val };
  if (typeof val === "number") {
    if (!Number.isFinite(val)) return { integerValue: "0" };
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === "string") return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => encodeFsValue(item)) } };
  }
  if (typeof val === "object") {
    const fields = {};
    Object.keys(val).forEach((k) => {
      if (val[k] !== undefined) {
        fields[k] = encodeFsValue(val[k]);
      }
    });
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function decodeFsValue(fsVal) {
  if (!fsVal || typeof fsVal !== "object") return null;
  if ("nullValue" in fsVal) return null;
  if ("booleanValue" in fsVal) return Boolean(fsVal.booleanValue);
  if ("integerValue" in fsVal) return Number(fsVal.integerValue);
  if ("doubleValue" in fsVal) return Number(fsVal.doubleValue);
  if ("stringValue" in fsVal) return String(fsVal.stringValue);
  if ("arrayValue" in fsVal) {
    const arr = fsVal.arrayValue && Array.isArray(fsVal.arrayValue.values) ? fsVal.arrayValue.values : [];
    return arr.map((item) => decodeFsValue(item));
  }
  if ("mapValue" in fsVal) {
    const out = {};
    const fields = fsVal.mapValue && fsVal.mapValue.fields ? fsVal.mapValue.fields : {};
    Object.keys(fields).forEach((k) => {
      out[k] = decodeFsValue(fields[k]);
    });
    return out;
  }
  return null;
}

function encodeFsDocument(obj) {
  const fields = {};
  Object.keys(obj || {}).forEach((k) => {
    if (obj[k] !== undefined) {
      fields[k] = encodeFsValue(obj[k]);
    }
  });
  return { fields };
}

function decodeFsDocument(doc) {
  if (!doc || typeof doc !== "object") return null;
  const out = {};
  const fields = doc.fields || {};
  Object.keys(fields).forEach((k) => {
    out[k] = decodeFsValue(fields[k]);
  });
  if (!out.id && doc.name) {
    const parts = String(doc.name).split("/");
    out.id = parts[parts.length - 1];
  }
  return out;
}

function getFirestoreBaseUrl(cfg) {
  const pid = encodeURIComponent(String(cfg.projectId || "").trim());
  return `https://firestore.googleapis.com/v1/projects/${pid}/databases/(default)/documents`;
}

async function fsWriteDoc(cfg, collection, docId, data) {
  try {
    if (!cfg || !cfg.projectId || !cfg.apiKey) {
      return { ok: false, status: 0, error: "Missing Firebase projectId or apiKey." };
    }
    const url = `${getFirestoreBaseUrl(cfg)}/${encodeURIComponent(collection)}/${encodeURIComponent(String(docId))}?key=${encodeURIComponent(cfg.apiKey)}`;
    const res = await fetch(url, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(encodeFsDocument(data))
    });
    if (!res.ok) {
      return { ok: false, status: res.status, error: `HTTP ${res.status}` };
    }
    return { ok: true, status: res.status };
  } catch (err) {
    return { ok: false, status: 0, error: err && err.message ? err.message : "Network error" };
  }
}

async function fsListCollection(cfg, collection) {
  try {
    if (!cfg || !cfg.projectId || !cfg.apiKey) {
      return { ok: false, status: 0, items: [], error: "Missing Firebase projectId or apiKey." };
    }
    const url = `${getFirestoreBaseUrl(cfg)}/${encodeURIComponent(collection)}?pageSize=200&key=${encodeURIComponent(cfg.apiKey)}`;
    const res = await fetch(url, { method: "GET" });
    if (!res.ok) {
      return { ok: false, status: res.status, items: [], error: `HTTP ${res.status}` };
    }
    const json = await res.json();
    const docs = Array.isArray(json.documents) ? json.documents : [];
    const items = docs.map((d) => decodeFsDocument(d)).filter(Boolean);
    return { ok: true, status: res.status, items };
  } catch (err) {
    return { ok: false, status: 0, items: [], error: err && err.message ? err.message : "Network error" };
  }
}

function parseFirebaseConfigInput(rawText) {
  const txt = String(rawText || "").trim();
  if (!txt) return null;
  const extract = (key) => {
    const re1 = new RegExp(`["']?${key}["']?\\s*[:=]\\s*["']([^"']+)["']`, "i");
    const m = txt.match(re1);
    return m ? m[1].trim() : "";
  };
  const projectId = extract("projectId");
  const apiKey = extract("apiKey");
  const authDomain = extract("authDomain");
  const storageBucket = extract("storageBucket");
  const messagingSenderId = extract("messagingSenderId");
  const appId = extract("appId");
  if (!projectId && !apiKey) return null;
  return { projectId, apiKey, authDomain, storageBucket, messagingSenderId, appId };
}

// ============================================================================
// DEFAULT SEED DATA (STRICT DOUBLE-QUOTED STRINGS)
// ============================================================================
const INITIAL_ADMINS = [
  {
    id: "adm-1",
    name: "Super Admin",
    email: "admin@uraantravels.in",
    mobile: "9830000000",
    password: "Uraan@123",
    role: "Super Admin",
    createdAt: "2026-01-01"
  }
];

const DEFAULT_ABOUT_PROFILE = {
  id: "main",
  agencyName: "URAAN Tours & Travels",
  tagline: "Curated Journeys Across Incredible India",
  logoUrl: "",
  logoShape: "square",
  logoWhiteBg: false,
  showAgencyName: true,
  adminInviteCode: DEFAULT_ADMIN_INVITE_CODE,
  adminName: "Partha Pratim Maiti",
  adminRole: "Founder & Chief Travel Curator",
  adminPhoto: "",
  bio: "Founded with a passion for heartfelt Indian hospitality, URAAN Tours & Travels designs seamless, transparent, and unforgettable holidays across mountains, beaches, heritage cities, and sacred retreats.",
  mission: "To make every Indian journey effortless through handpicked stays, honest INR pricing, reliable local transport, and round-the-clock human support.",
  welcomeQuote: "Every trip should feel like a story worth retelling. Let us plan the details while you soak in the views.",
  phone: "+91 98300 12345",
  whatsapp: "919830012345",
  email: "hello@uraantravels.in",
  address: "Park Street, Kolkata, West Bengal 700016",
  hours: "Mon - Sun: 9:30 AM - 8:30 PM",
  gstin: "",
  instagram: "https://instagram.com",
  facebook: "https://facebook.com",
  highlights: [
    { label: "Happy Travellers", value: "5,000+" },
    { label: "Indian Routes", value: "45+" },
    { label: "Partner Hotels", value: "180+" },
    { label: "Avg. Rating", value: "4.9 / 5" }
  ],
  strengths: [
    "Handpicked boutique hotels, heritage havelis & mountain resorts",
    "100% transparent INR pricing with zero hidden charges",
    "Dedicated local drivers & 24/7 WhatsApp trip coordinator",
    "Flexible rescheduling & instant digital GST Tax Invoices"
  ]
};

const INITIAL_PACKAGES = [
  {
    id: "pkg-darjeeling",
    title: "Darjeeling - Queen of the Hills",
    destination: "Darjeeling, West Bengal",
    category: "Hills",
    duration: "3N / 4D",
    mrp: 11499,
    discountPercent: 15,
    rating: 4.9,
    active: true,
    image: "https://images.unsplash.com/photo-1544735716-392fe2489ffa?auto=format&fit=crop&w=900&q=80",
    inclusions: ["3 Nights Boutique Hotel", "Daily Breakfast & Dinner", "Private AC Cab Transfers", "All Local Sightseeing"],
    itinerary: [
      "Day 1: Pickup from NJP / Bagdogra and scenic drive to Darjeeling. Evening Mall Road stroll.",
      "Day 2: Early morning Tiger Hill sunrise over Kanchenjunga, Ghoom Monastery & Batasia Loop.",
      "Day 3: Happy Valley Tea Estate tour, Himalayan Mountaineering Institute & Peace Pagoda.",
      "Day 4: Leisure breakfast and return drop to NJP / Bagdogra."
    ]
  },
  {
    id: "pkg-netarhat",
    title: "Netarhat - Queen of Chotanagpur",
    destination: "Netarhat, Jharkhand",
    category: "Hills",
    duration: "2N / 3D",
    mrp: 7999,
    discountPercent: 10,
    rating: 4.8,
    active: true,
    image: "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=900&q=80",
    inclusions: ["2 Nights Hill Resort", "Breakfast & Dinner", "Private SUV Transfers", "Local Guide"],
    itinerary: [
      "Day 1: Pickup from Ranchi, plateau drive to Netarhat & Magnolia Sunset Point.",
      "Day 2: Koel View Point sunrise, Pine Forests, Netarhat Dam & Lodh Falls.",
      "Day 3: Morning nature walk and return drop to Ranchi."
    ]
  },
  {
    id: "pkg-digha",
    title: "Digha & Mandarmani Coastal Escape",
    destination: "West Bengal Coast",
    category: "Beach",
    duration: "2N / 3D",
    mrp: 6499,
    discountPercent: 12,
    rating: 4.7,
    active: true,
    image: "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=900&q=80",
    inclusions: ["2 Nights Beachfront Resort", "Daily Breakfast", "AC Car Transfers", "Welcome Drink"],
    itinerary: [
      "Day 1: Arrival at Mandarmani, check-in to beach resort & sunset walk.",
      "Day 2: Drive to New Digha marine drive, Shankarpur harbour & beach time.",
      "Day 3: Relaxed coastal breakfast and return departure."
    ]
  },
  {
    id: "pkg-goa",
    title: "Vibrant North & South Goa Escape",
    destination: "Goa",
    category: "Beach",
    duration: "3N / 4D",
    mrp: 15999,
    discountPercent: 16,
    rating: 4.9,
    active: true,
    image: "https://images.unsplash.com/photo-1512343879784-a960bf40e7f2?auto=format&fit=crop&w=900&q=80",
    inclusions: ["3 Nights Beachside Resort", "Daily Buffet Breakfast", "Airport Transfers", "North & South Goa Tour"],
    itinerary: [
      "Day 1: Arrival at Goa Airport/Station, resort check-in & leisure evening at Baga Beach.",
      "Day 2: Fort Aguada, Calangute, Anjuna & Chapora Fort sunset.",
      "Day 3: Old Goa Churches, Mangueshi Temple, Miramar Beach & Mandovi River Cruise.",
      "Day 4: Relaxed morning breakfast and return transfer."
    ]
  },
  {
    id: "pkg-shimla-manali",
    title: "Shimla & Manali Himalayan Trail",
    destination: "Himachal Pradesh",
    category: "Hills",
    duration: "5N / 6D",
    mrp: 19999,
    discountPercent: 15,
    rating: 4.9,
    active: true,
    image: "https://images.unsplash.com/photo-1626621341517-bbf3d9990a23?auto=format&fit=crop&w=900&q=80",
    inclusions: ["5 Nights 3-Star Hotels", "Breakfast & Dinner", "Private SUV for 6 Days", "Tolls & Driver Allowance"],
    itinerary: [
      "Day 1: Arrive at Chandigarh, drive to Shimla and evening stroll at The Ridge.",
      "Day 2: Kufri excursion, Green Valley viewpoint & Jakhoo Temple visit.",
      "Day 3: Drive to Manali via Kullu Valley & Pandoh Dam.",
      "Day 4: Solang Valley snow point & Atal Tunnel excursion.",
      "Day 5: Hadimba Devi Temple, Vashisht Hot Springs & Old Manali cafes.",
      "Day 6: Departure drop back to Chandigarh."
    ]
  },
  {
    id: "pkg-varanasi",
    title: "Sacred Varanasi & Ganga Aarti",
    destination: "Varanasi, Uttar Pradesh",
    category: "Spiritual",
    duration: "2N / 3D",
    mrp: 9499,
    discountPercent: 12,
    rating: 4.9,
    active: true,
    image: "https://images.unsplash.com/photo-1561361513-2d000a50f0dc?auto=format&fit=crop&w=900&q=80",
    inclusions: ["2 Nights Heritage Stay", "Daily Breakfast", "Sunrise Boat Ride", "Kashi Vishwanath & Sarnath Tour"],
    itinerary: [
      "Day 1: Arrival in Varanasi, check-in & evening Ganga Aarti at Dashashwamedh Ghat.",
      "Day 2: Early morning sunrise boat ride, Kashi Vishwanath Temple & Sarnath excursion.",
      "Day 3: Morning walk through heritage alleys and departure drop."
    ]
  }
];

const INITIAL_CUSTOMERS = [
  { id: "cust-demo", mobile: "9830012345", password: "uraan123", name: "Ananya Mukherjee", createdAt: "2026-10-12" }
];

const INITIAL_RETAILERS = [
  {
    id: "ret-demo",
    mobile: "9876543210",
    password: "retailer123",
    agencyName: "Eastern Horizon Travels",
    ownerName: "Debashish Roy",
    walletBalance: 50000,
    commissionPercent: 10,
    approved: true,
    createdAt: "2026-09-01"
  }
];

const INITIAL_BOOKINGS = [
  {
    id: "bkg-seed-1",
    bookingCode: "URN-2026-4120",
    invoiceNumber: "INV-2026-4120",
    packageId: "pkg-darjeeling",
    packageTitle: "Darjeeling - Queen of the Hills",
    duration: "3N / 4D",
    customerName: "Ananya Mukherjee",
    customerMobile: "9830012345",
    travelDate: "2026-12-28",
    guests: 2,
    baseMrpTotal: 22998,
    discountPercent: 15,
    discountAmount: 3450,
    taxableAmount: 19548,
    cgstAmount: 489,
    sgstAmount: 489,
    gstAmount: 978,
    totalAmount: 20526,
    paymentMethod: "UPI",
    paymentStatus: "Paid",
    status: "Confirmed",
    source: "Customer",
    createdAt: "2026-12-10"
  }
];

const INITIAL_CUSTOM_REQUESTS = [
  {
    id: "req-seed-1",
    requestId: "PLN-2026-8450",
    fullName: "Ananya Mukherjee",
    mobile: "9830012345",
    pickupCity: "Kolkata (NJP)",
    destinations: "Gangtok & North Sikkim (Lachung)",
    startDate: "2027-01-12",
    endDate: "2027-01-16",
    durationLabel: "4N / 5D",
    adults: 2,
    children: 0,
    budgetRange: "₹20,000 - ₹35,000",
    hotelCategory: "4-Star Boutique",
    transport: "Private Innova Crysta",
    mealPlan: "Breakfast & Dinner (MAP)",
    notes: "Prefer scenic mountain-view rooms and relaxed morning starts.",
    status: "Plan Sent",
    adminReply: "We have curated a comfortable 4N/5D Sikkim itinerary with mountain-view stays and all permits arranged.",
    revisionNote: "",
    createdAt: "2026-12-15",
    customPlan: {
      planTitle: "Mystic Gangtok & Lachung Retreat",
      destinations: "Gangtok - Lachung - Yumthang Valley",
      startDate: "2027-01-12",
      endDate: "2027-01-16",
      adults: 2,
      children: 0,
      hotelDetails: "4-Star Mountain View Resorts (Gangtok & Lachung)",
      transportDetails: "Private SUV (Innova / Xylo) with experienced hill driver",
      mealPlan: "Daily Breakfast & Dinner (MAP)",
      baseCost: 34000,
      discountType: "percent",
      discountValue: 10,
      gstRate: 5,
      validTill: "2027-01-05",
      advanceNote: "Pay 100% online now to lock permits & rooms immediately.",
      itinerary: [
        { day: 1, title: "NJP / Bagdogra to Gangtok", details: "Private pickup and scenic drive along Teesta River. Check-in and evening MG Marg stroll.", stay: "Gangtok 4-Star Resort", meals: "Dinner" },
        { day: 2, title: "Tsomgo Lake & Baba Mandir", details: "High-altitude excursion to Tsomgo Lake and Baba Harbhajan Singh Mandir with permits included.", stay: "Gangtok 4-Star Resort", meals: "Breakfast & Dinner" },
        { day: 3, title: "Gangtok to Lachung", details: "Scenic mountain drive passing Seven Sisters Waterfall and Singhik Viewpoint.", stay: "Lachung Valley Retreat", meals: "Breakfast & Dinner" },
        { day: 4, title: "Yumthang Valley & Return to Gangtok", details: "Morning visit to Yumthang Valley of Flowers and hot springs, then return to Gangtok.", stay: "Gangtok 4-Star Resort", meals: "Breakfast & Dinner" },
        { day: 5, title: "Departure Drop", details: "Relaxed breakfast and drop back to NJP / Bagdogra Airport.", stay: "Checkout", meals: "Breakfast" }
      ],
      inclusions: [
        "4 Nights 4-Star accommodation on twin sharing",
        "Protected Area Permits for Tsomgo Lake & North Sikkim",
        "Private SUV for entire tour including tolls & parking",
        "Daily Breakfast & Dinner"
      ],
      exclusions: [
        "Airfare / Train tickets",
        "Nathu La Pass optional permit fee",
        "Personal expenses & heater charges"
      ]
    }
  }
];

const INITIAL_NOTES = [
  {
    id: "note-seed-1",
    title: "Best Time to Visit Darjeeling & Sikkim",
    category: "Travel Guide",
    coverImage: "https://images.unsplash.com/photo-1544735716-392fe2489ffa?auto=format&fit=crop&w=800&q=80",
    summary: "Quick seasonal breakdown for clear Kanchenjunga views, rhododendron blooms, and snowfall tips.",
    content: "October to December offers the clearest skies for sunrise over Kanchenjunga at Tiger Hill. Spring (March to May) brings pleasant weather and blooming rhododendrons in North Sikkim. Always carry light woollens even in summer, and book protected-area permits 48 hours ahead with your voter ID or passport.",
    published: true,
    pinned: true,
    createdAt: "2026-12-01"
  },
  {
    id: "note-seed-2",
    title: "Packing Checklist for Himalayan Family Trips",
    category: "Packing Tips",
    coverImage: "https://images.unsplash.com/photo-1626621341517-bbf3d9990a23?auto=format&fit=crop&w=800&q=80",
    summary: "Essential warm layers, medicines, and ID proofs to pack before heading to Himachal or Kashmir.",
    content: "1. Layered clothing (thermals, fleece, windproof jacket).\n2. Comfortable walking shoes with good grip.\n3. UV sunglasses, sunscreen, and lip balm.\n4. Motion sickness tablets and basic first-aid kit.\n5. Original photo ID copies (Aadhaar / Voter ID / Passport) for hotel check-ins and permits.\n6. Portable power bank for cold-weather phone battery drops.",
    published: true,
    pinned: false,
    createdAt: "2026-12-05"
  },
  {
    id: "note-seed-3",
    title: "Winter Offer: Extra Group Savings Across India",
    category: "Updates",
    coverImage: "https://images.unsplash.com/photo-1512343879784-a960bf40e7f2?auto=format&fit=crop&w=800&q=80",
    summary: "Travelling with 6 or more friends or family members? Request a custom quote for extra savings.",
    content: "This winter season, URAAN Tours & Travels is offering dedicated SUV upgrades and complimentary welcome dinners on select group departures of 6+ travellers to Goa, Varanasi, Darjeeling, and Shimla-Manali. Submit a Custom Tour Plan request on our home page to receive your personalised quotation.",
    published: true,
    pinned: false,
    createdAt: "2026-12-12"
  }
];

const DEFAULT_FB_CONFIG = {
  apiKey: "",
  authDomain: "",
  projectId: "",
  storageBucket: "",
  messagingSenderId: "",
  appId: "",
  connected: false,
  pollSeconds: 0,
  autoSync: true,
  lastSyncAt: ""
};

const DEFAULT_HERO_SETTINGS = {
  id: "default",
  autoSlide: true,
  intervalSec: 4,
  transition: "fade",
  pauseOnHover: true,
  showControls: true,
  heroTitle: "Explore Incredible India With",
  heroHighlight: "Warmth & Clarity",
  heroSubtitle: "Handpicked hill stations, coastal escapes, heritage palaces, and custom-built family tours with instant GST Tax Invoices."
};

const INITIAL_HERO_SLIDES = [
  {
    id: "hero-taj",
    imageUrl: "https://images.unsplash.com/photo-1524492412937-b28074a5d7da?auto=format&fit=crop&w=1800&q=80",
    caption: "Taj Mahal, Agra",
    badgeText: "CURATED JOURNEYS ACROSS INCREDIBLE INDIA",
    source: "url",
    active: true,
    sizeKB: 0,
    fallbackClass: "from-[#0e4f58] via-[#136570] to-[#0b3940]",
    createdAt: "2026-12-01"
  },
  {
    id: "hero-darjeeling",
    imageUrl: "https://images.unsplash.com/photo-1544735716-392fe2489ffa?auto=format&fit=crop&w=1800&q=80",
    caption: "Darjeeling Tea Gardens",
    badgeText: "MISTY HILLS OF DARJEELING & SIKKIM",
    source: "url",
    active: true,
    sizeKB: 0,
    fallbackClass: "from-[#0f4c5c] via-[#1b6b63] to-[#0d3538]",
    createdAt: "2026-12-02"
  },
  {
    id: "hero-goa",
    imageUrl: "https://images.unsplash.com/photo-1512343879784-a960bf40e7f2?auto=format&fit=crop&w=1800&q=80",
    caption: "Goa Sunset Coastline",
    badgeText: "SUN-KISSED BEACHES & COASTAL ESCAPES",
    source: "url",
    active: true,
    sizeKB: 0,
    fallbackClass: "from-[#164e63] via-[#9a3412]/80 to-[#0c3f47]",
    createdAt: "2026-12-03"
  },
  {
    id: "hero-kerala",
    imageUrl: "https://images.unsplash.com/photo-1602216056096-3b40cc0c9944?auto=format&fit=crop&w=1800&q=80",
    caption: "Kerala Backwaters",
    badgeText: "SERENE BACKWATERS OF KERALA",
    source: "url",
    active: true,
    sizeKB: 0,
    fallbackClass: "from-[#0d4d4c] via-[#115e59] to-[#0a3636]",
    createdAt: "2026-12-04"
  },
  {
    id: "hero-varanasi",
    imageUrl: "https://images.unsplash.com/photo-1561361513-2d000a50f0dc?auto=format&fit=crop&w=1800&q=80",
    caption: "Varanasi Ganga Ghats",
    badgeText: "ROYAL HERITAGE & SPIRITUAL JOURNEYS",
    source: "url",
    active: true,
    sizeKB: 0,
    fallbackClass: "from-[#1e3a5f] via-[#7c2d12]/80 to-[#0c3f47]",
    createdAt: "2026-12-05"
  }
];

// ============================================================================
// SHARED UI HELPERS & BRAND LOGO
// ============================================================================
function StatusBadge({ status }) {
  const s = String(status || "Pending");
  let cls = "bg-amber-100 text-amber-800 border-amber-200";
  if (s === "Confirmed" || s === "Approved" || s === "Published") {
    cls = "bg-emerald-100 text-emerald-800 border-emerald-200";
  } else if (s === "Cancelled" || s === "Closed" || s === "Suspended") {
    cls = "bg-red-100 text-red-700 border-red-200";
  } else if (s === "Plan Sent" || s === "Quote Sent") {
    cls = "bg-sky-100 text-sky-800 border-sky-200";
  } else if (s === "Revision Requested") {
    cls = "bg-orange-100 text-orange-800 border-orange-200";
  } else if (s === "Reviewed") {
    cls = "bg-indigo-100 text-indigo-800 border-indigo-200";
  }
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${cls}`}>
      {s}
    </span>
  );
}

function IconClose({ className = "w-4 h-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

function UpiQrSvg() {
  return (
    <div className="p-3 rounded-xl bg-white border border-[#e8e2d9] flex flex-col items-center gap-2">
      <svg className="w-28 h-28" viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg">
        <rect width="120" height="120" rx="8" fill="#ffffff" />
        <rect x="8" y="8" width="32" height="32" rx="4" stroke="#0f4c5c" strokeWidth="6" />
        <rect x="18" y="18" width="12" height="12" rx="2" fill="#0f4c5c" />
        <rect x="80" y="8" width="32" height="32" rx="4" stroke="#0f4c5c" strokeWidth="6" />
        <rect x="90" y="18" width="12" height="12" rx="2" fill="#0f4c5c" />
        <rect x="8" y="80" width="32" height="32" rx="4" stroke="#0f4c5c" strokeWidth="6" />
        <rect x="18" y="90" width="12" height="12" rx="2" fill="#0f4c5c" />
        <rect x="50" y="10" width="8" height="8" fill="#0f4c5c" />
        <rect x="62" y="18" width="8" height="8" fill="#e36414" />
        <rect x="50" y="30" width="8" height="8" fill="#0f4c5c" />
        <rect x="50" y="48" width="10" height="10" fill="#0f4c5c" />
        <rect x="66" y="48" width="10" height="10" fill="#e36414" />
        <rect x="82" y="48" width="10" height="10" fill="#0f4c5c" />
        <rect x="98" y="48" width="10" height="10" fill="#0f4c5c" />
        <rect x="12" y="52" width="12" height="8" fill="#0f4c5c" />
        <rect x="30" y="52" width="12" height="8" fill="#e36414" />
        <rect x="50" y="66" width="8" height="14" fill="#0f4c5c" />
        <rect x="64" y="70" width="14" height="8" fill="#0f4c5c" />
        <rect x="84" y="68" width="10" height="10" fill="#e36414" />
        <rect x="98" y="72" width="12" height="12" fill="#0f4c5c" />
        <rect x="52" y="92" width="12" height="12" fill="#e36414" />
        <rect x="70" y="90" width="10" height="18" fill="#0f4c5c" />
        <rect x="88" y="94" width="20" height="14" fill="#0f4c5c" />
      </svg>
      <span className="text-[11px] font-bold text-[#0f4c5c]">Scan &amp; Pay via UPI (Demo)</span>
      <span className="text-[10px] text-[#0f4c5c]/60">uraantravels@upi</span>
    </div>
  );
}

function BrandLogo({ profile, size = "md", dark = false, showTagline = false }) {
  const p = profile || DEFAULT_ABOUT_PROFILE;
  const [imgErr, setImgErr] = useState(false);

  useEffect(() => {
    setImgErr(false);
  }, [p.logoUrl]);

  const shape = p.logoShape === "circle" || p.logoShape === "wide" ? p.logoShape : "square";
  const hasLogo = Boolean(p.logoUrl && !imgErr);
  const showName = p.showAgencyName !== false;

  const sizeMap = {
    sm: { box: "w-8 h-8", wide: "h-8 max-w-[120px]", icon: "w-4 h-4", title: "text-base", sub: "text-[9px]" },
    lg: { box: "w-12 h-12", wide: "h-12 max-w-[180px]", icon: "w-6 h-6", title: "text-2xl", sub: "text-[11px]" },
    md: { box: "w-10 h-10", wide: "h-10 max-w-[155px]", icon: "w-5 h-5", title: "text-lg", sub: "text-[10px]" }
  };
  const sz = sizeMap[size] || sizeMap.md;
  const roundedCls = shape === "circle" ? "rounded-full" : "rounded-xl";
  const whiteBgCls = p.logoWhiteBg ? "bg-white p-1 border border-[#e8e2d9]" : "";

  const agencyLabel = p.agencyName || "URAAN Tours & Travels";
  const parts = agencyLabel.split(" ");
  const shortTitle = parts[0] || "URAAN";
  const subTitle = parts.slice(1).join(" ") || "TOURS & TRAVELS";

  return (
    <span className="inline-flex items-center gap-2.5 text-left">
      {hasLogo ? (
        <span className={`inline-flex items-center justify-center overflow-hidden shrink-0 ${shape === "wide" ? sz.wide : sz.box} ${roundedCls} ${whiteBgCls}`}>
          <img
            src={p.logoUrl}
            alt={agencyLabel}
            onError={() => setImgErr(true)}
            className={shape === "wide" ? "h-full w-auto max-w-full object-contain" : "w-full h-full object-cover"}
          />
        </span>
      ) : (
        <span className={`inline-flex items-center justify-center shrink-0 ${sz.box} ${roundedCls} ${dark ? "bg-[#e36414]" : "bg-[#0f4c5c]"} text-white shadow-sm`}>
          <svg className={sz.icon} viewBox="0 0 24 24" fill="none" stroke={dark ? "#ffffff" : "#fb8b24"} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M22 2L11 13" />
            <path d="M22 2L15 22L11 13L2 9L22 2Z" />
          </svg>
        </span>
      )}
      {showName && (
        <span className="leading-tight">
          <span className={`block font-extrabold tracking-tight ${sz.title} ${dark ? "text-white" : "text-[#0f4c5c]"}`}>
            {shortTitle}
          </span>
          <span className={`block font-bold uppercase tracking-widest ${sz.sub} ${dark ? "text-orange-300" : "text-[#e36414]"}`}>
            {showTagline ? (p.tagline || subTitle) : subTitle}
          </span>
        </span>
      )}
    </span>
  );
}

// ============================================================================
// PRINTABLE PDF TAX INVOICE & CUSTOM PLAN PROPOSAL HELPERS
// ============================================================================
function getSafeImgSrc(url) {
  const s = String(url || "").trim();
  if (!s) return "";
  if (s.startsWith("https://") || s.startsWith("http://") || s.startsWith("data:image/")) {
    return escapeHtml(s);
  }
  return "";
}

function printTaxInvoicePdf(booking, aboutProfile) {
  try {
    if (!booking) return;
    const p = aboutProfile || DEFAULT_ABOUT_PROFILE;
    const win = window.open("", "_blank", "width=900,height=700");
    if (!win) return;

    const logoSrc = getSafeImgSrc(p.logoUrl);
    const logoHtml = logoSrc
      ? `<img src="${logoSrc}" alt="${escapeHtml(p.agencyName || "URAAN")}" style="height:44px;width:auto;max-width:140px;object-fit:contain;border-radius:8px;background:#fff;padding:4px;" />`
      : `<div style="width:42px;height:42px;border-radius:10px;background:#e36414;color:#fff;font-weight:800;font-size:18px;display:flex;align-items:center;justify-content:center;">U</div>`;

    const gstinRow = p.gstin ? `<div><strong>GSTIN:</strong> ${escapeHtml(p.gstin)}</div>` : "";
    const discPct = Number(booking.discountPercent) || 0;
    const mrpTotal = Number(booking.baseMrpTotal) || Number(booking.totalAmount) || 0;
    const discAmt = Number(booking.discountAmount) || 0;
    const taxableAmt = Number(booking.taxableAmount) || Math.max(0, mrpTotal - discAmt);
    const cgstAmt = Number(booking.cgstAmount) || Math.round(taxableAmt * 0.025);
    const sgstAmt = Number(booking.sgstAmount) || Math.round(taxableAmt * 0.025);
    const grandTotal = Number(booking.totalAmount) || taxableAmt + cgstAmt + sgstAmt;

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <title>Tax Invoice - ${escapeHtml(booking.invoiceNumber || booking.bookingCode)}</title>
  <style>
    body { font-family: Arial, Helvetica, sans-serif; color: #0f4c5c; margin: 0; padding: 28px; background: #faf7f2; }
    .sheet { max-width: 780px; margin: 0 auto; background: #fff; border: 1px solid #e8e2d9; border-radius: 16px; overflow: hidden; }
    .hdr { background: #0f4c5c; color: #fff; padding: 24px 28px; display: flex; justify-content: space-between; align-items: center; gap: 16px; }
    .brand { display: flex; align-items: center; gap: 12px; }
    .body { padding: 28px; }
    .grid { display: flex; justify-content: space-between; gap: 20px; margin-bottom: 24px; font-size: 13px; line-height: 1.55; }
    table { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13px; }
    th { background: #faf7f2; text-align: left; padding: 10px 12px; border-bottom: 2px solid #e8e2d9; font-size: 12px; text-transform: uppercase; }
    td { padding: 10px 12px; border-bottom: 1px solid #e8e2d9; }
    .right { text-align: right; }
    .total { background: #fff3e8; font-weight: 800; font-size: 15px; color: #e36414; }
    .ftr { margin-top: 24px; padding-top: 14px; border-top: 1px solid #e8e2d9; font-size: 11px; color: #556; display: flex; justify-content: space-between; }
    @media print { body { background: #fff; padding: 0; } .sheet { border: none; border-radius: 0; } }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="hdr">
      <div class="brand">
        ${logoHtml}
        <div>
          <div style="font-size:20px;font-weight:800;">${escapeHtml(p.agencyName || "URAAN Tours & Travels")}</div>
          <div style="font-size:11px;color:#fbbf24;">${escapeHtml(p.tagline || "Curated Journeys Across Incredible India")}</div>
        </div>
      </div>
      <div style="text-align:right;font-size:12px;">
        <div style="font-size:16px;font-weight:800;letter-spacing:1px;">TAX INVOICE</div>
        <div>Invoice: ${escapeHtml(booking.invoiceNumber || generateInvoiceNo(booking.bookingCode))}</div>
        <div>Ticket: ${escapeHtml(booking.bookingCode)}</div>
      </div>
    </div>
    <div class="body">
      <div class="grid">
        <div>
          <div style="font-weight:800;color:#e36414;font-size:11px;text-transform:uppercase;margin-bottom:4px;">Billed From</div>
          <div><strong>${escapeHtml(p.agencyName || "URAAN Tours & Travels")}</strong></div>
          <div>${escapeHtml(p.address || "")}</div>
          <div>Phone: ${escapeHtml(p.phone || "")}</div>
          <div>Email: ${escapeHtml(p.email || "")}</div>
          ${gstinRow}
        </div>
        <div style="text-align:right;">
          <div style="font-weight:800;color:#e36414;font-size:11px;text-transform:uppercase;margin-bottom:4px;">Billed To</div>
          <div><strong>${escapeHtml(booking.customerName || "Traveller")}</strong></div>
          <div>Mobile: +91 ${escapeHtml(booking.customerMobile || "")}</div>
          <div>Travel Date: ${escapeHtml(booking.travelDate || "")}</div>
          <div>Guests: ${escapeHtml(booking.guests || 1)}</div>
          <div>Status: <strong>${escapeHtml(booking.status || "Confirmed")}</strong> (${escapeHtml(booking.paymentMethod || "UPI")} - ${escapeHtml(booking.paymentStatus || "Paid")})</div>
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th>Description</th>
            <th class="right">Amount (INR)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>${escapeHtml(booking.packageTitle || "Tour Package")}</strong><br/><span style="font-size:11px;color:#556;">Duration: ${escapeHtml(booking.duration || "Standard")} | Guests: ${escapeHtml(booking.guests || 1)}</span></td>
            <td class="right">${escapeHtml(formatINR(mrpTotal))}</td>
          </tr>
          ${discAmt > 0 ? `<tr><td>Package Discount ${discPct > 0 ? `(${escapeHtml(discPct)}%)` : ""}</td><td class="right" style="color:#047857;">-${escapeHtml(formatINR(discAmt))}</td></tr>` : ""}
          <tr><td>Taxable Value</td><td class="right">${escapeHtml(formatINR(taxableAmt))}</td></tr>
          <tr><td>CGST (2.5%)</td><td class="right">${escapeHtml(formatINR(cgstAmt))}</td></tr>
          <tr><td>SGST (2.5%)</td><td class="right">${escapeHtml(formatINR(sgstAmt))}</td></tr>
          <tr class="total"><td>Grand Total</td><td class="right">${escapeHtml(formatINR(grandTotal))}</td></tr>
        </tbody>
      </table>
      <div class="ftr">
        <span>Issued on: ${escapeHtml(booking.createdAt || getTodayDate())}</span>
        <span>This is a computer-generated invoice. Thank you for travelling with us!</span>
      </div>
    </div>
  </div>
</body>
</html>`;

    win.document.open();
    win.document.write(html);
    win.document.close();
    window.setTimeout(() => {
      try {
        win.focus();
        win.print();
      } catch (e) {
        // Ignore print dialog cancellation
      }
    }, 350);
  } catch (e) {
    // Ignore popup errors gracefully
  }
}

function printCustomPlanPdf(req, aboutProfile) {
  try {
    if (!req || !req.customPlan) return;
    const p = aboutProfile || DEFAULT_ABOUT_PROFILE;
    const plan = req.customPlan;
    const pr = calcPlanPricing(plan.baseCost, plan.discountType, plan.discountValue, plan.gstRate);
    const dn = calcDaysNights(plan.startDate || req.startDate, plan.endDate || req.endDate);
    const win = window.open("", "_blank", "width=920,height=740");
    if (!win) return;

    const logoSrc = getSafeImgSrc(p.logoUrl);
    const logoHtml = logoSrc
      ? `<img src="${logoSrc}" alt="${escapeHtml(p.agencyName || "URAAN")}" style="height:44px;width:auto;max-width:140px;object-fit:contain;border-radius:8px;background:#fff;padding:4px;" />`
      : `<div style="width:42px;height:42px;border-radius:10px;background:#e36414;color:#fff;font-weight:800;font-size:18px;display:flex;align-items:center;justify-content:center;">U</div>`;

    const itinHtml = (plan.itinerary || []).map((d) => `
      <div style="border-left:4px solid #e36414;background:#faf7f2;padding:10px 14px;border-radius:8px;margin-bottom:8px;">
        <div style="font-weight:800;font-size:13px;">Day ${escapeHtml(d.day)}: ${escapeHtml(d.title || "")}</div>
        <div style="font-size:12px;color:#334;margin-top:3px;">${escapeHtml(d.details || "")}</div>
        <div style="font-size:11px;color:#556;margin-top:4px;"><strong>Stay:</strong> ${escapeHtml(d.stay || "-")} &nbsp;|&nbsp; <strong>Meals:</strong> ${escapeHtml(d.meals || "-")}</div>
      </div>
    `).join("");

    const incHtml = (plan.inclusions || []).map((x) => `<li>${escapeHtml(x)}</li>`).join("");
    const excHtml = (plan.exclusions || []).map((x) => `<li>${escapeHtml(x)}</li>`).join("");

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <title>Custom Proposal - ${escapeHtml(req.requestId)}</title>
  <style>
    body { font-family: Arial, Helvetica, sans-serif; color: #0f4c5c; margin: 0; padding: 24px; background: #faf7f2; }
    .sheet { max-width: 800px; margin: 0 auto; background: #fff; border: 1px solid #e8e2d9; border-radius: 16px; overflow: hidden; }
    .hdr { background: #0f4c5c; color: #fff; padding: 22px 26px; display: flex; justify-content: space-between; align-items: center; }
    .body { padding: 24px 26px; font-size: 13px; line-height: 1.5; }
    .cards { display: flex; gap: 12px; flex-wrap: wrap; margin: 12px 0 18px; }
    .card { flex: 1; min-width: 150px; background: #faf7f2; border: 1px solid #e8e2d9; border-radius: 10px; padding: 10px 12px; font-size: 12px; }
    table { width: 100%; border-collapse: collapse; margin-top: 14px; font-size: 13px; }
    td { padding: 8px 10px; border-bottom: 1px solid #e8e2d9; }
    .right { text-align: right; }
    .total { background: #fff3e8; font-weight: 800; color: #e36414; font-size: 15px; }
    .cols { display: flex; gap: 18px; margin-top: 16px; }
    .col { flex: 1; background: #faf7f2; padding: 12px; border-radius: 10px; font-size: 12px; }
    @media print { body { background: #fff; padding: 0; } .sheet { border: none; border-radius: 0; } }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="hdr">
      <div style="display:flex;align-items:center;gap:12px;">
        ${logoHtml}
        <div>
          <div style="font-size:19px;font-weight:800;">${escapeHtml(p.agencyName || "URAAN Tours & Travels")}</div>
          <div style="font-size:11px;color:#fbbf24;">CUSTOMISED TOUR PROPOSAL</div>
        </div>
      </div>
      <div style="text-align:right;font-size:12px;">
        <div><strong>Ref:</strong> ${escapeHtml(req.requestId)}</div>
        <div><strong>Valid Till:</strong> ${escapeHtml(plan.validTill || "-")}</div>
      </div>
    </div>
    <div class="body">
      <h2 style="margin:0 0 4px;">${escapeHtml(plan.planTitle || req.destinations)}</h2>
      <div style="font-size:12px;color:#556;">Prepared for <strong>${escapeHtml(req.fullName)}</strong> (+91 ${escapeHtml(req.mobile)}) &bull; ${escapeHtml(plan.destinations || req.destinations)}</div>
      <div class="cards">
        <div class="card"><strong>Dates</strong><br/>${escapeHtml(plan.startDate || req.startDate)} to ${escapeHtml(plan.endDate || req.endDate)} (${escapeHtml(dn ? dn.label : req.durationLabel || "Custom")})</div>
        <div class="card"><strong>Travellers</strong><br/>${escapeHtml(plan.adults || 2)} Adult(s)${plan.children ? `, ${escapeHtml(plan.children)} Child(ren)` : ""}</div>
        <div class="card"><strong>Hotel</strong><br/>${escapeHtml(plan.hotelDetails || "-")}</div>
        <div class="card"><strong>Transport</strong><br/>${escapeHtml(plan.transportDetails || "-")}</div>
      </div>
      <h3 style="margin:14px 0 8px;font-size:14px;">Day-by-Day Itinerary</h3>
      ${itinHtml}
      <div class="cols">
        <div class="col"><strong style="color:#047857;">Inclusions</strong><ul style="margin:6px 0 0 16px;padding:0;">${incHtml}</ul></div>
        <div class="col"><strong style="color:#b91c1c;">Exclusions</strong><ul style="margin:6px 0 0 16px;padding:0;">${excHtml}</ul></div>
      </div>
      <table>
        <tbody>
          <tr><td>Base Tour Package Cost</td><td class="right">${escapeHtml(formatINR(pr.baseCost))}</td></tr>
          ${pr.discountAmount > 0 ? `<tr><td>Special Discount ${pr.discountType === "percent" ? `(${escapeHtml(pr.discountValue)}%)` : "(Flat)"}</td><td class="right" style="color:#047857;">-${escapeHtml(formatINR(pr.discountAmount))}</td></tr>` : ""}
          <tr><td>Taxable Value</td><td class="right">${escapeHtml(formatINR(pr.taxableValue))}</td></tr>
          <tr><td>GST (${escapeHtml(pr.gstRate)}%)</td><td class="right">${escapeHtml(formatINR(pr.gstAmount))}</td></tr>
          <tr class="total"><td>Grand Total Proposal</td><td class="right">${escapeHtml(formatINR(pr.grandTotal))}</td></tr>
        </tbody>
      </table>
      ${plan.advanceNote ? `<p style="font-size:12px;color:#334;margin-top:12px;"><strong>Note:</strong> ${escapeHtml(plan.advanceNote)}</p>` : ""}
      <div style="margin-top:16px;font-size:11px;color:#556;border-top:1px solid #e8e2d9;padding-top:10px;">
        Contact: ${escapeHtml(p.phone || "")} | ${escapeHtml(p.email || "")} | ${escapeHtml(p.address || "")}
      </div>
    </div>
  </div>
</body>
</html>`;

    win.document.open();
    win.document.write(html);
    win.document.close();
    window.setTimeout(() => {
      try {
        win.focus();
        win.print();
      } catch (e) {
        // Ignore print errors
      }
    }, 350);
  } catch (e) {
    // Ignore popup errors
  }
}

// ============================================================================
// TOP-LEVEL COMPONENT: ADMIN AUTH (LOGIN, SIGN UP & FORGOT PASSWORD)
// ============================================================================
function AdminAuth({ aboutProfile, admins, setAdmins, onLoginSuccess, onSyncDoc, showToast }) {
  const [mode, setMode] = useState("login");
  const [showPwd, setShowPwd] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [infoMsg, setInfoMsg] = useState("");

  // Login state
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");

  // Signup state
  const [suName, setSuName] = useState("");
  const [suEmail, setSuEmail] = useState("");
  const [suMobile, setSuMobile] = useState("");
  const [suRole, setSuRole] = useState("Operations Manager");
  const [suPassword, setSuPassword] = useState("");
  const [suInvite, setSuInvite] = useState("");

  // Forgot password state
  const [fpStep, setFpStep] = useState(1);
  const [fpIdentifier, setFpIdentifier] = useState("");
  const [fpMethod, setFpMethod] = useState("otp");
  const [fpGeneratedOtp, setFpGeneratedOtp] = useState("");
  const [fpEnteredOtp, setFpEnteredOtp] = useState("");
  const [fpRecoveryCode, setFpRecoveryCode] = useState("");
  const [fpNewPassword, setFpNewPassword] = useState("");
  const [fpConfirmPassword, setFpConfirmPassword] = useState("");

  const activeInviteCode = String((aboutProfile && aboutProfile.adminInviteCode) || DEFAULT_ADMIN_INVITE_CODE).trim().toUpperCase();
  const isDefaultInvite = activeInviteCode === DEFAULT_ADMIN_INVITE_CODE;

  const switchMode = (m) => {
    setMode(m);
    setErrorMsg("");
    setInfoMsg("");
    setFpStep(1);
  };

  const findAdminByIdentifier = (raw) => {
    const clean = String(raw || "").trim().toLowerCase();
    const digits = clean.replace(/[^0-9]/g, "");
    return admins.find((a) => {
      const emailMatch = String(a.email || "").trim().toLowerCase() === clean;
      const mobMatch = digits.length === 10 && String(a.mobile || "").replace(/[^0-9]/g, "") === digits;
      return emailMatch || mobMatch;
    });
  };

  const handleLogin = (e) => {
    e.preventDefault();
    setErrorMsg("");
    const found = findAdminByIdentifier(identifier);
    if (!found || found.password !== password) {
      setErrorMsg("Invalid admin email/mobile or password.");
      return;
    }
    showToast(`Welcome back, ${found.name}!`, "success");
    onLoginSuccess(found.email);
  };

  const handleSignup = (e) => {
    e.preventDefault();
    setErrorMsg("");
    const emailClean = suEmail.trim().toLowerCase();
    const mobClean = suMobile.replace(/[^0-9]/g, "");
    const inviteClean = suInvite.trim().toUpperCase();

    if (!suName.trim()) {
      setErrorMsg("Please enter your full name.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailClean)) {
      setErrorMsg("Please enter a valid email address.");
      return;
    }
    if (mobClean.length !== 10) {
      setErrorMsg("Please enter a valid 10-digit mobile number.");
      return;
    }
    if (suPassword.length < 6) {
      setErrorMsg("Password must be at least 6 characters.");
      return;
    }
    if (inviteClean !== activeInviteCode) {
      setErrorMsg("Invalid Secret Admin Invite Code.");
      return;
    }
    if (admins.some((a) => String(a.email || "").toLowerCase() === emailClean || String(a.mobile || "") === mobClean)) {
      setErrorMsg("An admin account with this email or mobile already exists.");
      return;
    }

    const newAdmin = {
      id: "adm-" + Date.now(),
      name: suName.trim(),
      email: emailClean,
      mobile: mobClean,
      password: suPassword,
      role: suRole.trim() || "Admin",
      createdAt: getTodayDate()
    };
    setAdmins((prev) => [...prev, newAdmin]);
    onSyncDoc("admins", newAdmin.id, newAdmin);
    showToast("Admin account created & logged in!", "success");
    onLoginSuccess(newAdmin.email);
  };

  const handleFpStep1 = (e) => {
    e.preventDefault();
    setErrorMsg("");
    setInfoMsg("");
    const found = findAdminByIdentifier(fpIdentifier);
    if (!found) {
      setErrorMsg("No admin account found for that email or mobile number.");
      return;
    }
    if (fpMethod === "otp") {
      const code = generateOtp();
      setFpGeneratedOtp(code);
      setFpEnteredOtp("");
      setInfoMsg(`Demo OTP sent: ${code}`);
    } else {
      setInfoMsg("Enter your Secret Admin Recovery Code below to reset your password.");
    }
    setFpStep(2);
  };

  const handleFpResendOtp = () => {
    const code = generateOtp();
    setFpGeneratedOtp(code);
    setInfoMsg(`New demo OTP generated: ${code}`);
  };

  const handleFpReset = (e) => {
    e.preventDefault();
    setErrorMsg("");
    const found = findAdminByIdentifier(fpIdentifier);
    if (!found) {
      setErrorMsg("Admin account not found.");
      return;
    }
    if (fpMethod === "otp") {
      if (fpEnteredOtp.trim() !== fpGeneratedOtp) {
        setErrorMsg("Incorrect 6-digit OTP.");
        return;
      }
    } else {
      if (fpRecoveryCode.trim().toUpperCase() !== activeInviteCode) {
        setErrorMsg("Invalid Secret Admin Recovery Code.");
        return;
      }
    }
    if (fpNewPassword.length < 6) {
      setErrorMsg("New password must be at least 6 characters.");
      return;
    }
    if (fpNewPassword !== fpConfirmPassword) {
      setErrorMsg("Passwords do not match.");
      return;
    }

    const updated = { ...found, password: fpNewPassword };
    setAdmins((prev) => prev.map((a) => (a.id === found.id ? updated : a)));
    onSyncDoc("admins", updated.id, updated);
    setPassword("");
    setIdentifier(found.email);
    showToast("Password updated! Please sign in with your new password.", "success");
    switchMode("login");
  };

  return (
    <div className="max-w-md mx-auto px-4 py-12">
      <div className="bg-white rounded-3xl border border-[#e8e2d9] shadow-xl p-7 space-y-5 text-xs">
        <div className="flex flex-col items-center text-center space-y-2">
          <BrandLogo profile={aboutProfile} size="md" dark={false} showTagline={false} />
          <h2 className="text-2xl font-extrabold text-[#0f4c5c]">Admin Portal Access</h2>
          <p className="text-[#0f4c5c]/65">Manage packages, bookings, custom plans, hero banners &amp; brand settings.</p>
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] font-bold">
          {[
            { id: "login", label: "Login" },
            { id: "signup", label: "Sign Up" },
            { id: "forgot", label: "Forgot" }
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => switchMode(t.id)}
              className={`py-2 rounded-lg transition-colors ${mode === t.id ? "bg-[#0f4c5c] text-white" : "text-[#0f4c5c] hover:bg-white"}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 font-semibold">{errorMsg}</div>
        )}
        {infoMsg && (
          <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 font-semibold">{infoMsg}</div>
        )}

        {mode === "login" && (
          <form onSubmit={handleLogin} className="space-y-3">
            <input
              type="text"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="Admin Email or 10-Digit Mobile"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]"
            />
            <div className="relative">
              <input
                type={showPwd ? "text" : "password"}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] pr-16"
              />
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-[#e36414]"
              >
                {showPwd ? "Hide" : "Show"}
              </button>
            </div>
            <button type="submit" className="w-full py-3 rounded-xl bg-[#0f4c5c] hover:bg-[#e36414] text-white font-bold transition-colors">
              Sign In to Admin Portal
            </button>
            <div className="flex justify-between text-[11px] font-bold pt-1">
              <button type="button" onClick={() => switchMode("forgot")} className="text-[#e36414] hover:underline">Forgot Password?</button>
              <button type="button" onClick={() => switchMode("signup")} className="text-[#0f4c5c] hover:underline">Create Admin Account</button>
            </div>
            <div className="p-3 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] text-[11px] text-[#0f4c5c]/75">
              Demo Login: <strong>admin@uraantravels.in</strong> / <strong>Uraan@123</strong>
            </div>
          </form>
        )}

        {mode === "signup" && (
          <form onSubmit={handleSignup} className="space-y-2.5">
            <input type="text" required value={suName} onChange={(e) => setSuName(e.target.value)} placeholder="Full Name *" className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
            <input type="email" required value={suEmail} onChange={(e) => setSuEmail(e.target.value)} placeholder="Email Address *" className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
            <div className="grid grid-cols-2 gap-2">
              <input type="tel" required maxLength={10} value={suMobile} onChange={(e) => setSuMobile(e.target.value)} placeholder="10-Digit Mobile *" className="px-3 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
              <input type="text" value={suRole} onChange={(e) => setSuRole(e.target.value)} placeholder="Role" className="px-3 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
            </div>
            <input type="password" required value={suPassword} onChange={(e) => setSuPassword(e.target.value)} placeholder="Password (min 6 chars) *" className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
            <input type="text" required value={suInvite} onChange={(e) => setSuInvite(e.target.value)} placeholder="Secret Admin Invite Code *" className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] uppercase" />
            {isDefaultInvite && (
              <p className="text-[10px] text-amber-800 bg-amber-50 p-2 rounded-lg border border-amber-200">
                Setup Hint: Default invite code is <strong>{DEFAULT_ADMIN_INVITE_CODE}</strong> (change it later in Account &amp; Security).
              </p>
            )}
            <button type="submit" className="w-full py-3 rounded-xl bg-[#e36414] hover:bg-[#c8550e] text-white font-bold">
              Create Admin Account
            </button>
          </form>
        )}

        {mode === "forgot" && fpStep === 1 && (
          <form onSubmit={handleFpStep1} className="space-y-3">
            <input
              type="text"
              required
              value={fpIdentifier}
              onChange={(e) => setFpIdentifier(e.target.value)}
              placeholder="Registered Email or 10-Digit Mobile"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]"
            />
            <div className="grid grid-cols-2 gap-2 font-bold">
              <button type="button" onClick={() => setFpMethod("otp")} className={`py-2 rounded-xl border ${fpMethod === "otp" ? "bg-[#0f4c5c] text-white border-[#0f4c5c]" : "bg-[#faf7f2] border-[#e8e2d9]"}`}>
                6-Digit Demo OTP
              </button>
              <button type="button" onClick={() => setFpMethod("code")} className={`py-2 rounded-xl border ${fpMethod === "code" ? "bg-[#0f4c5c] text-white border-[#0f4c5c]" : "bg-[#faf7f2] border-[#e8e2d9]"}`}>
                Recovery Code
              </button>
            </div>
            <button type="submit" className="w-full py-3 rounded-xl bg-[#e36414] text-white font-bold">
              Continue →
            </button>
          </form>
        )}

        {mode === "forgot" && fpStep === 2 && (
          <form onSubmit={handleFpReset} className="space-y-2.5">
            {fpMethod === "otp" ? (
              <div className="flex gap-2">
                <input type="text" required maxLength={6} value={fpEnteredOtp} onChange={(e) => setFpEnteredOtp(e.target.value)} placeholder="Enter 6-Digit OTP" className="flex-1 px-3 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] tracking-widest font-bold" />
                <button type="button" onClick={handleFpResendOtp} className="px-3 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] font-bold">Resend</button>
              </div>
            ) : (
              <input type="text" required value={fpRecoveryCode} onChange={(e) => setFpRecoveryCode(e.target.value)} placeholder="Secret Admin Recovery Code" className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] uppercase" />
            )}
            <input type="password" required value={fpNewPassword} onChange={(e) => setFpNewPassword(e.target.value)} placeholder="New Password (min 6 chars)" className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
            <input type="password" required value={fpConfirmPassword} onChange={(e) => setFpConfirmPassword(e.target.value)} placeholder="Confirm New Password" className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
            <button type="submit" className="w-full py-3 rounded-xl bg-[#0f4c5c] text-white font-bold">Reset Password</button>
            <button type="button" onClick={() => setFpStep(1)} className="w-full py-1.5 text-[#0f4c5c]/70 font-bold hover:underline">← Back</button>
          </form>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// TOP-LEVEL COMPONENT: ADMIN ABOUT, LOGO, NOTES & SECURITY TAB
// ============================================================================
function AdminAboutNotesTab({
  aboutProfile,
  setAboutProfile,
  notes,
  setNotes,
  admins,
  setAdmins,
  currentAdmin,
  onPreviewAbout,
  onSyncDoc,
  showToast
}) {
  const [subTab, setSubTab] = useState("profile");
  const [draft, setDraft] = useState(() => ({ ...DEFAULT_ABOUT_PROFILE, ...aboutProfile }));
  const [strengthsText, setStrengthsText] = useState(() =>
    (Array.isArray(aboutProfile.strengths) ? aboutProfile.strengths : DEFAULT_ABOUT_PROFILE.strengths).join("\n")
  );

  // Notes editor state
  const [editingNoteId, setEditingNoteId] = useState("");
  const [nTitle, setNTitle] = useState("");
  const [nCategory, setNCategory] = useState("Travel Guide");
  const [nCover, setNCover] = useState("");
  const [nSummary, setNSummary] = useState("");
  const [nContent, setNContent] = useState("");
  const [nPinned, setNPinned] = useState(false);
  const [nPublished, setNPublished] = useState(true);

  // Security state
  const [currPwd, setCurrPwd] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [confPwd, setConfPwd] = useState("");
  const [inviteInput, setInviteInput] = useState(() => aboutProfile.adminInviteCode || DEFAULT_ADMIN_INVITE_CODE);
  const [confirmDelAdm, setConfirmDelAdm] = useState("");

  useEffect(() => {
    setDraft({ ...DEFAULT_ABOUT_PROFILE, ...aboutProfile });
    setInviteInput(aboutProfile.adminInviteCode || DEFAULT_ADMIN_INVITE_CODE);
  }, [aboutProfile]);

  const handleSaveProfile = (e) => {
    e.preventDefault();
    const cleanStrengths = strengthsText.split("\n").map((s) => s.trim()).filter(Boolean);
    const updated = {
      ...draft,
      id: "main",
      strengths: cleanStrengths.length > 0 ? cleanStrengths : DEFAULT_ABOUT_PROFILE.strengths
    };
    setAboutProfile(updated);
    onSyncDoc("aboutProfile", "main", updated);
    showToast("Agency details, logo & founder profile saved!", "success");
  };

  const handleLogoUpload = async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const dataUrl = await processLogoFile(file);
      const next = { ...draft, logoUrl: dataUrl };
      setDraft(next);
      setAboutProfile(next);
      onSyncDoc("aboutProfile", "main", next);
      showToast("Brand logo uploaded & applied across all portals!", "success");
    } catch (err) {
      showToast(err.message || "Logo upload failed.", "error");
    } finally {
      e.target.value = "";
    }
  };

  const handleFounderPhotoUpload = async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 800, 0.78);
      setDraft((prev) => ({ ...prev, adminPhoto: dataUrl }));
      showToast("Founder photo uploaded! Click Save Details to apply.", "success");
    } catch (err) {
      showToast("Founder photo upload failed.", "error");
    } finally {
      e.target.value = "";
    }
  };

  const handleNoteCoverUpload = async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 640, 0.65);
      setNCover(dataUrl);
      showToast("Note cover image ready!", "success");
    } catch (err) {
      showToast("Cover image upload failed.", "error");
    } finally {
      e.target.value = "";
    }
  };

  const handleImportNoteText = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || "");
      setNContent(text);
      if (!nTitle.trim()) {
        setNTitle(String(file.name || "").replace(/\.(txt|md)$/i, ""));
      }
      showToast("Imported text file into note editor!", "success");
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const resetNoteForm = () => {
    setEditingNoteId("");
    setNTitle("");
    setNCategory("Travel Guide");
    setNCover("");
    setNSummary("");
    setNContent("");
    setNPinned(false);
    setNPublished(true);
  };

  const handleSaveNote = (e) => {
    e.preventDefault();
    if (!nTitle.trim() || !nContent.trim()) {
      showToast("Note title and content are required.", "error");
      return;
    }
    const obj = {
      id: editingNoteId || "note-" + Date.now(),
      title: nTitle.trim(),
      category: nCategory,
      coverImage: nCover.trim(),
      summary: nSummary.trim() || nContent.trim().slice(0, 120),
      content: nContent.trim(),
      pinned: nPinned,
      published: nPublished,
      createdAt: getTodayDate()
    };
    setNotes((prev) => {
      const exists = prev.some((x) => x.id === obj.id);
      return exists ? prev.map((x) => (x.id === obj.id ? obj : x)) : [obj, ...prev];
    });
    onSyncDoc("notes", obj.id, obj);
    resetNoteForm();
    showToast(editingNoteId ? "Note updated!" : "New travel note saved!", "success");
  };

  const handleChangePassword = (e) => {
    e.preventDefault();
    if (!currentAdmin) return;
    if (currPwd !== currentAdmin.password) {
      showToast("Current password is incorrect.", "error");
      return;
    }
    if (newPwd.length < 6) {
      showToast("New password must be at least 6 characters.", "error");
      return;
    }
    if (newPwd !== confPwd) {
      showToast("New passwords do not match.", "error");
      return;
    }
    const updated = { ...currentAdmin, password: newPwd };
    setAdmins((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
    onSyncDoc("admins", updated.id, updated);
    setCurrPwd("");
    setNewPwd("");
    setConfPwd("");
    showToast("Admin password updated successfully!", "success");
  };

  const handleSaveInviteCode = (e) => {
    e.preventDefault();
    const code = inviteInput.trim().toUpperCase();
    if (code.length < 6) {
      showToast("Invite code must be at least 6 characters.", "error");
      return;
    }
    const updated = { ...aboutProfile, adminInviteCode: code, id: "main" };
    setAboutProfile(updated);
    onSyncDoc("aboutProfile", "main", updated);
    showToast("Secret Admin Invite & Recovery Code updated!", "success");
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {[
            { id: "profile", label: "Brand Logo, Founder & About Details" },
            { id: "notes", label: `Upload & Manage Notes (${notes.length})` },
            { id: "security", label: "Account & Security" }
          ].map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setSubTab(st.id)}
              className={`px-3.5 py-2 rounded-xl font-bold border ${subTab === st.id ? "bg-[#e36414] text-white border-[#e36414]" : "bg-white text-[#0f4c5c] border-[#e8e2d9]"}`}
            >
              {st.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={onPreviewAbout} className="px-3.5 py-2 rounded-xl bg-[#0f4c5c] text-white font-bold">
          Preview Customer About Us →
        </button>
      </div>

      {subTab === "profile" && (
        <form onSubmit={handleSaveProfile} className="space-y-5">
          {/* BRAND LOGO MANAGER */}
          <div className="bg-white rounded-3xl border border-[#e8e2d9] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-[#0f4c5c]">Brand Logo Manager</h3>
                <p className="text-[#0f4c5c]/65">Updates Navbar, Footer, About Us, Login Modals, Browser Favicon &amp; PDF Invoices.</p>
              </div>
              {draft.logoUrl && (
                <button
                  type="button"
                  onClick={() => {
                    const next = { ...draft, logoUrl: "" };
                    setDraft(next);
                    setAboutProfile(next);
                    onSyncDoc("aboutProfile", "main", next);
                    showToast("Reset to default URAAN emblem.", "info");
                  }}
                  className="px-3 py-1.5 rounded-lg bg-red-100 text-red-700 font-bold"
                >
                  Reset Logo
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
              <div className="space-y-3">
                <input
                  type="text"
                  value={draft.logoUrl || ""}
                  onChange={(e) => setDraft((prev) => ({ ...prev, logoUrl: e.target.value }))}
                  placeholder="Paste Logo Image URL (https://...)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <label className="px-4 py-2 rounded-xl bg-[#0f4c5c] text-white font-bold cursor-pointer">
                    Upload Logo (PNG / WebP / SVG)
                    <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={handleLogoUpload} className="hidden" />
                  </label>
                  <select
                    value={draft.logoShape || "square"}
                    onChange={(e) => setDraft((prev) => ({ ...prev, logoShape: e.target.value }))}
                    className="px-3 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] font-bold"
                  >
                    <option value="square">Rounded Square</option>
                    <option value="circle">Circle</option>
                    <option value="wide">Wide Wordmark</option>
                  </select>
                </div>
                <div className="flex flex-wrap gap-4 font-semibold">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={Boolean(draft.logoWhiteBg)} onChange={(e) => setDraft((prev) => ({ ...prev, logoWhiteBg: e.target.checked }))} className="accent-[#e36414]" />
                    White badge background
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={draft.showAgencyName !== false} onChange={(e) => setDraft((prev) => ({ ...prev, showAgencyName: e.target.checked }))} className="accent-[#e36414]" />
                    Show agency name next to logo
                  </label>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2">
                <div className="p-3 rounded-xl bg-white border border-[#e8e2d9] flex items-center justify-between">
                  <BrandLogo profile={draft} size="sm" dark={false} />
                  <span className="text-[10px] text-[#0f4c5c]/50 font-bold">NAVBAR</span>
                </div>
                <div className="p-3 rounded-xl bg-[#0f4c5c] flex items-center justify-between">
                  <BrandLogo profile={draft} size="sm" dark={true} />
                  <span className="text-[10px] text-white/60 font-bold">HEADER / FOOTER</span>
                </div>
              </div>
            </div>
          </div>

          {/* FOUNDER PHOTO MANAGER */}
          <div className="bg-white rounded-3xl border border-[#e8e2d9] p-6 grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
            <div className="md:col-span-2 space-y-3">
              <h3 className="text-base font-extrabold text-[#0f4c5c]">Founder Portrait &amp; Identity</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input type="text" value={draft.adminName || ""} onChange={(e) => setDraft((p) => ({ ...p, adminName: e.target.value }))} placeholder="Founder Full Name" className="px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
                <input type="text" value={draft.adminRole || ""} onChange={(e) => setDraft((p) => ({ ...p, adminRole: e.target.value }))} placeholder="Role / Title" className="px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
              </div>
              <input type="text" value={draft.adminPhoto || ""} onChange={(e) => setDraft((p) => ({ ...p, adminPhoto: e.target.value }))} placeholder="Founder Photo URL (or upload below)" className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
              <div className="flex flex-wrap gap-2">
                <label className="px-4 py-2 rounded-xl bg-[#0f4c5c] text-white font-bold cursor-pointer">
                  Upload Founder Photo
                  <input type="file" accept="image/*" onChange={handleFounderPhotoUpload} className="hidden" />
                </label>
                {draft.adminPhoto && (
                  <button type="button" onClick={() => setDraft((p) => ({ ...p, adminPhoto: "" }))} className="px-3 py-2 rounded-xl bg-red-100 text-red-700 font-bold">
                    Remove Photo
                  </button>
                )}
              </div>
              <textarea rows={2} value={draft.welcomeQuote || ""} onChange={(e) => setDraft((p) => ({ ...p, welcomeQuote: e.target.value }))} placeholder="Founder welcome quote..." className="w-full px-3.5 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
            </div>
            <div className="bg-[#faf7f2] rounded-2xl border border-[#e8e2d9] p-4 flex justify-center">
              <FounderPortrait profile={draft} size="preview" />
            </div>
          </div>

          {/* AGENCY & CONTACT DETAILS */}
          <div className="bg-white rounded-3xl border border-[#e8e2d9] p-6 space-y-4">
            <h3 className="text-base font-extrabold text-[#0f4c5c]">Agency Overview &amp; Contact</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input type="text" value={draft.agencyName || ""} onChange={(e) => setDraft((p) => ({ ...p, agencyName: e.target.value }))} placeholder="Agency Name" className="px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
              <input type="text" value={draft.tagline || ""} onChange={(e) => setDraft((p) => ({ ...p, tagline: e.target.value }))} placeholder="Tagline" className="px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
              <input type="text" value={draft.phone || ""} onChange={(e) => setDraft((p) => ({ ...p, phone: e.target.value }))} placeholder="Phone" className="px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
              <input type="text" value={draft.whatsapp || ""} onChange={(e) => setDraft((p) => ({ ...p, whatsapp: e.target.value }))} placeholder="WhatsApp Number (9198...)" className="px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
              <input type="email" value={draft.email || ""} onChange={(e) => setDraft((p) => ({ ...p, email: e.target.value }))} placeholder="Email" className="px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
              <input type="text" value={draft.gstin || ""} onChange={(e) => setDraft((p) => ({ ...p, gstin: e.target.value }))} placeholder="GSTIN (Optional)" className="px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
              <input type="text" value={draft.address || ""} onChange={(e) => setDraft((p) => ({ ...p, address: e.target.value }))} placeholder="Office Address" className="px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
              <input type="text" value={draft.hours || ""} onChange={(e) => setDraft((p) => ({ ...p, hours: e.target.value }))} placeholder="Working Hours" className="px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
            </div>
            <textarea rows={2} value={draft.bio || ""} onChange={(e) => setDraft((p) => ({ ...p, bio: e.target.value }))} placeholder="About Agency Bio" className="w-full px-3.5 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
            <textarea rows={2} value={draft.mission || ""} onChange={(e) => setDraft((p) => ({ ...p, mission: e.target.value }))} placeholder="Mission Statement" className="w-full px-3.5 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
            <textarea rows={3} value={strengthsText} onChange={(e) => setStrengthsText(e.target.value)} placeholder="Why travel with us (one bullet per line)" className="w-full px-3.5 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
            <button type="submit" className="px-6 py-3 rounded-xl bg-[#e36414] hover:bg-[#c8550e] text-white font-bold">
              Save All Profile &amp; Brand Details
            </button>
          </div>
        </form>
      )}

      {subTab === "notes" && (
        <div className="space-y-5">
          <form onSubmit={handleSaveNote} className="bg-white rounded-3xl border border-[#e8e2d9] p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-extrabold text-[#0f4c5c]">{editingNoteId ? "Edit Travel Note" : "Publish New Note / Travel Guide"}</h3>
              <label className="px-3 py-1.5 rounded-lg bg-[#faf7f2] border border-[#e8e2d9] font-bold cursor-pointer">
                Import .txt / .md
                <input type="file" accept=".txt,.md,text/plain" onChange={handleImportNoteText} className="hidden" />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input type="text" required value={nTitle} onChange={(e) => setNTitle(e.target.value)} placeholder="Note Title *" className="px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
              <select value={nCategory} onChange={(e) => setNCategory(e.target.value)} className="px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]">
                <option>Travel Guide</option>
                <option>Packing Tips</option>
                <option>Updates</option>
              </select>
            </div>
            <input type="text" value={nSummary} onChange={(e) => setNSummary(e.target.value)} placeholder="Short summary (shown in compact card)" className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
            <div className="flex flex-wrap gap-2 items-center">
              <input type="text" value={nCover} onChange={(e) => setNCover(e.target.value)} placeholder="Cover Image URL (or upload)" className="flex-1 px-3.5 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
              <label className="px-3 py-2 rounded-xl bg-[#0f4c5c] text-white font-bold cursor-pointer">
                Upload Cover
                <input type="file" accept="image/*" onChange={handleNoteCoverUpload} className="hidden" />
              </label>
            </div>
            <textarea rows={4} required value={nContent} onChange={(e) => setNContent(e.target.value)} placeholder="Full note content..." className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-1.5 font-bold cursor-pointer">
                <input type="checkbox" checked={nPinned} onChange={(e) => setNPinned(e.target.checked)} className="accent-[#e36414]" /> Pin to Top
              </label>
              <label className="flex items-center gap-1.5 font-bold cursor-pointer">
                <input type="checkbox" checked={nPublished} onChange={(e) => setNPublished(e.target.checked)} className="accent-[#e36414]" /> Published
              </label>
              <div className="ml-auto flex gap-2">
                {editingNoteId && (
                  <button type="button" onClick={resetNoteForm} className="px-4 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] font-bold">Cancel</button>
                )}
                <button type="submit" className="px-5 py-2 rounded-xl bg-[#e36414] text-white font-bold">
                  {editingNoteId ? "Update Note" : "Publish Note"}
                </button>
              </div>
            </div>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {notes.map((n) => (
              <div key={n.id} className="bg-white rounded-2xl border border-[#e8e2d9] p-4 space-y-2 flex flex-col justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {n.pinned && <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">Pinned</span>}
                    <span className="text-[10px] font-bold text-[#e36414] uppercase">{n.category}</span>
                    <span className={`ml-auto px-2 py-0.5 rounded text-[10px] font-bold ${n.published ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-700"}`}>
                      {n.published ? "Live" : "Draft"}
                    </span>
                  </div>
                  <p className="font-extrabold text-[#0f4c5c] text-sm">{n.title}</p>
                  <p className="text-[#0f4c5c]/70 line-clamp-2">{n.summary}</p>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-2 border-t border-[#e8e2d9]">
                  <button
                    type="button"
                    onClick={() => {
                      const upd = { ...n, pinned: !n.pinned };
                      setNotes((prev) => prev.map((x) => (x.id === n.id ? upd : x)));
                      onSyncDoc("notes", n.id, upd);
                    }}
                    className="px-2 py-1 rounded bg-[#faf7f2] border border-[#e8e2d9] font-bold"
                  >
                    {n.pinned ? "Unpin" : "Pin"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingNoteId(n.id);
                      setNTitle(n.title || "");
                      setNCategory(n.category || "Travel Guide");
                      setNCover(n.coverImage || "");
                      setNSummary(n.summary || "");
                      setNContent(n.content || "");
                      setNPinned(Boolean(n.pinned));
                      setNPublished(Boolean(n.published));
                    }}
                    className="px-2 py-1 rounded bg-[#0f4c5c] text-white font-bold"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNotes((prev) => prev.filter((x) => x.id !== n.id));
                      showToast("Note deleted.", "info");
                    }}
                    className="px-2 py-1 rounded bg-red-100 text-red-700 font-bold ml-auto"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === "security" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <form onSubmit={handleChangePassword} className="bg-white rounded-3xl border border-[#e8e2d9] p-6 space-y-3">
            <h3 className="text-base font-extrabold text-[#0f4c5c]">Change My Password</h3>
            <input type="password" required value={currPwd} onChange={(e) => setCurrPwd(e.target.value)} placeholder="Current Password" className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
            <input type="password" required value={newPwd} onChange={(e) => setNewPwd(e.target.value)} placeholder="New Password (min 6 chars)" className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
            <input type="password" required value={confPwd} onChange={(e) => setConfPwd(e.target.value)} placeholder="Confirm New Password" className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
            <button type="submit" className="w-full py-2.5 rounded-xl bg-[#0f4c5c] text-white font-bold">Update Password</button>
          </form>

          <form onSubmit={handleSaveInviteCode} className="bg-white rounded-3xl border border-[#e8e2d9] p-6 space-y-3">
            <h3 className="text-base font-extrabold text-[#0f4c5c]">Secret Admin Invite &amp; Recovery Code</h3>
            <p className="text-[#0f4c5c]/70">Used for new admin Sign Up and Forgot Password recovery.</p>
            <input type="text" required value={inviteInput} onChange={(e) => setInviteInput(e.target.value)} placeholder="e.g., URAAN-TEAM-99" className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] uppercase font-bold" />
            <button type="submit" className="w-full py-2.5 rounded-xl bg-[#e36414] text-white font-bold">Save Invite Code</button>
          </form>

          <div className="lg:col-span-2 bg-white rounded-3xl border border-[#e8e2d9] p-6 space-y-3">
            <h3 className="text-base font-extrabold text-[#0f4c5c]">Registered Admin Accounts ({admins.length})</h3>
            <div className="space-y-2">
              {admins.map((a) => (
                <div key={a.id} className="p-3 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <strong className="text-[#0f4c5c]">{a.name}</strong> ({a.role})
                    <div className="text-[11px] text-[#0f4c5c]/70">{a.email} &bull; +91 {a.mobile}</div>
                  </div>
                  {admins.length > 1 && (!currentAdmin || currentAdmin.id !== a.id) && (
                    confirmDelAdm === a.id ? (
                      <div className="flex gap-1.5">
                        <button type="button" onClick={() => { setAdmins((prev) => prev.filter((x) => x.id !== a.id)); setConfirmDelAdm(""); showToast("Admin removed.", "info"); }} className="px-2.5 py-1 rounded bg-red-600 text-white font-bold">Confirm</button>
                        <button type="button" onClick={() => setConfirmDelAdm("")} className="px-2.5 py-1 rounded bg-white border border-[#e8e2d9] font-bold">Cancel</button>
                      </div>
                    ) : (
                      <button type="button" onClick={() => setConfirmDelAdm(a.id)} className="px-3 py-1 rounded bg-red-100 text-red-700 font-bold">Remove</button>
                    )
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// TOP-LEVEL COMPONENT: ADMIN DATABASE (FIREBASE REST API & JSON BACKUP)
// ============================================================================
function AdminDatabaseTab({
  fbConfig,
  setFbConfig,
  syncLogs,
  onPushAll,
  onPullAll,
  onExportBackup,
  onImportBackup,
  showToast
}) {
  const [pasteBox, setPasteBox] = useState("");
  const [draft, setDraft] = useState(() => ({ ...DEFAULT_FB_CONFIG, ...fbConfig }));
  const [testing, setTesting] = useState(false);
  const [testMsg, setTestMsg] = useState("");
  const [testOk, setTestOk] = useState(false);

  const firestoreRulesSnippet = [
    "rules_version = '2';",
    "service cloud.firestore {",
    "  match /databases/{database}/documents {",
    "    match /{document=**} {",
    "      // Testing only! Lock down with Firebase Auth before going live.",
    "      allow read, write: if true;",
    "    }",
    "  }",
    "}"
  ].join("\n");

  const handleSmartParse = () => {
    const parsed = parseFirebaseConfigInput(pasteBox);
    if (!parsed) {
      showToast("Could not parse config. Paste a valid firebaseConfig snippet.", "error");
      return;
    }
    setDraft((prev) => ({ ...prev, ...parsed }));
    showToast("Parsed Firebase fields! Click Save & Test Connection.", "success");
  };

  const handleTestAndSave = async () => {
    const pid = String(draft.projectId || "").trim();
    const key = String(draft.apiKey || "").trim();
    if (!pid || !key) {
      showToast("Both projectId and apiKey are required.", "error");
      return;
    }
    setTesting(true);
    setTestMsg("");
    const res = await fsListCollection({ projectId: pid, apiKey: key }, "packages");
    if (res.ok) {
      const next = { ...draft, projectId: pid, apiKey: key, connected: true, lastSyncAt: new Date().toLocaleTimeString("en-IN") };
      setFbConfig(next);
      setDraft(next);
      setTestOk(true);
      setTestMsg("Connected to Cloud Firestore successfully!");
      showToast("Cloud Firestore connected!", "success");
    } else {
      let hint = `Connection failed (${res.error}).`;
      if (res.status === 400) hint = "HTTP 400: Invalid API key or project ID.";
      if (res.status === 403) hint = "HTTP 403: Permission denied. Check Firestore Security Rules.";
      if (res.status === 404) hint = "HTTP 404: Firestore database not found. Enable Cloud Firestore in Firebase Console.";
      setTestOk(false);
      setTestMsg(hint);
      setFbConfig((prev) => ({ ...prev, connected: false }));
      showToast(hint, "error");
    }
    setTesting(false);
  };

  const handleRestoreFile = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || "{}"));
        onImportBackup(parsed);
      } catch (err) {
        showToast("Invalid JSON backup file.", "error");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="bg-white rounded-3xl border border-[#e8e2d9] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-extrabold text-[#0f4c5c]">Firebase Cloud Firestore Sync (REST API)</h3>
            <p className="text-[#0f4c5c]/70">Runs on localStorage by default. Connect a real Firestore database to sync across devices.</p>
          </div>
          <span className={`px-3 py-1 rounded-full font-bold border ${fbConfig.connected ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-slate-100 text-slate-600 border-slate-200"}`}>
            {fbConfig.connected ? "Cloud Live" : "Local Mode"}
          </span>
        </div>

        <div className="space-y-2">
          <textarea rows={3} value={pasteBox} onChange={(e) => setPasteBox(e.target.value)} placeholder="Smart Paste: Paste firebaseConfig object or JSON here..." className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] font-mono text-[11px]" />
          <button type="button" onClick={handleSmartParse} className="px-4 py-1.5 rounded-lg bg-[#0f4c5c] text-white font-bold">Parse Config</button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input type="text" value={draft.projectId || ""} onChange={(e) => setDraft((p) => ({ ...p, projectId: e.target.value }))} placeholder="projectId *" className="px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
          <input type="text" value={draft.apiKey || ""} onChange={(e) => setDraft((p) => ({ ...p, apiKey: e.target.value }))} placeholder="apiKey *" className="px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
          <input type="text" value={draft.authDomain || ""} onChange={(e) => setDraft((p) => ({ ...p, authDomain: e.target.value }))} placeholder="authDomain (optional)" className="px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
          <input type="text" value={draft.appId || ""} onChange={(e) => setDraft((p) => ({ ...p, appId: e.target.value }))} placeholder="appId (optional)" className="px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
        </div>

        {testMsg && (
          <div className={`p-3 rounded-xl font-semibold border ${testOk ? "bg-emerald-50 text-emerald-800 border-emerald-200" : "bg-red-50 text-red-700 border-red-200"}`}>
            {testMsg}
          </div>
        )}

        <div className="flex flex-wrap gap-2 items-center">
          <button type="button" disabled={testing} onClick={handleTestAndSave} className="px-4 py-2.5 rounded-xl bg-[#e36414] text-white font-bold disabled:opacity-50">
            {testing ? "Testing..." : "Save & Test Connection"}
          </button>
          <button type="button" onClick={() => onPushAll(draft)} className="px-4 py-2.5 rounded-xl bg-[#0f4c5c] text-white font-bold">
            Push Local → Cloud
          </button>
          <button type="button" onClick={() => onPullAll(draft, false)} className="px-4 py-2.5 rounded-xl bg-white border border-[#0f4c5c] text-[#0f4c5c] font-bold">
            Pull Cloud → Local
          </button>
          {fbConfig.connected && (
            <button
              type="button"
              onClick={() => {
                setFbConfig((prev) => ({ ...prev, connected: false }));
                setDraft((prev) => ({ ...prev, connected: false }));
                showToast("Switched back to Local Mode.", "info");
              }}
              className="px-3 py-2 rounded-xl bg-red-100 text-red-700 font-bold"
            >
              Disconnect
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-[#e8e2d9]">
          <label className="flex items-center gap-1.5 font-bold cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(fbConfig.autoSync)}
              onChange={(e) => setFbConfig((prev) => ({ ...prev, autoSync: e.target.checked }))}
              className="accent-[#e36414]"
            />
            Auto-sync changes when connected
          </label>
          <label className="flex items-center gap-2 font-bold">
            <span>Auto-Pull Interval:</span>
            <select
              value={Number(fbConfig.pollSeconds) || 0}
              onChange={(e) => setFbConfig((prev) => ({ ...prev, pollSeconds: Number(e.target.value) || 0 }))}
              className="px-2.5 py-1 rounded-lg bg-[#faf7f2] border border-[#e8e2d9]"
            >
              <option value={0}>Off</option>
              <option value={15}>15s</option>
              <option value={30}>30s</option>
              <option value={60}>60s</option>
            </select>
          </label>
          {fbConfig.lastSyncAt && <span className="text-[#0f4c5c]/60 ml-auto">Last Sync: {fbConfig.lastSyncAt}</span>}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white rounded-3xl border border-[#e8e2d9] p-6 space-y-3">
          <h3 className="text-base font-extrabold text-[#0f4c5c]">JSON Backup &amp; Restore</h3>
          <p className="text-[#0f4c5c]/70">Export all packages, bookings, hero slides, admins, notes &amp; settings as one JSON file.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onExportBackup} className="px-4 py-2 rounded-xl bg-[#0f4c5c] text-white font-bold">Download JSON Backup</button>
            <label className="px-4 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] font-bold cursor-pointer">
              Restore from JSON
              <input type="file" accept="application/json,.json" onChange={handleRestoreFile} className="hidden" />
            </label>
          </div>
          <h4 className="font-extrabold text-[#0f4c5c] pt-2">Recent Sync Log</h4>
          <div className="max-h-36 overflow-y-auto space-y-1 text-[11px]">
            {syncLogs.length === 0 ? (
              <p className="text-[#0f4c5c]/50">No cloud sync activity yet.</p>
            ) : (
              syncLogs.map((l, idx) => (
                <div key={idx} className={`p-2 rounded-lg border ${l.ok ? "bg-emerald-50 border-emerald-200 text-emerald-900" : "bg-red-50 border-red-200 text-red-800"}`}>
                  <strong>{l.ts}</strong>: {l.message}
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white rounded-3xl border border-[#e8e2d9] p-6 space-y-3">
          <h3 className="text-base font-extrabold text-[#0f4c5c]">Sample firestore.rules (Test Mode)</h3>
          <pre className="p-3 rounded-xl bg-slate-900 text-emerald-300 text-[11px] overflow-x-auto">{firestoreRulesSnippet}</pre>
          <button
            type="button"
            onClick={() => {
              try {
                navigator.clipboard.writeText(firestoreRulesSnippet);
                showToast("Copied firestore.rules snippet!", "success");
              } catch (e) {
                showToast("Copy unavailable in this browser context.", "info");
              }
            }}
            className="px-3 py-1.5 rounded-lg bg-[#faf7f2] border border-[#e8e2d9] font-bold"
          >
            Copy Rules Snippet
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// TOP-LEVEL COMPONENT: ADMIN CUSTOMISED TOUR PLAN BUILDER MODAL
// ============================================================================
function AdminPlanBuilderModal({ req, aboutProfile, onClose, onSave }) {
  const existing = req.customPlan || {};
  const [fullName, setFullName] = useState(req.fullName || "");
  const [mobile, setMobile] = useState(req.mobile || "");
  const [planTitle, setPlanTitle] = useState(existing.planTitle || `${req.destinations || "Custom"} Tour Plan`);
  const [destinations, setDestinations] = useState(existing.destinations || req.destinations || "");
  const [startDate, setStartDate] = useState(existing.startDate || req.startDate || getTodayDate());
  const [endDate, setEndDate] = useState(existing.endDate || req.endDate || getTodayDate());
  const [adults, setAdults] = useState(existing.adults || req.adults || 2);
  const [children, setChildren] = useState(existing.children || req.children || 0);
  const [hotelDetails, setHotelDetails] = useState(existing.hotelDetails || req.hotelCategory || "3-Star Boutique Hotel");
  const [transportDetails, setTransportDetails] = useState(existing.transportDetails || req.transport || "Private AC SUV");
  const [mealPlan, setMealPlan] = useState(existing.mealPlan || req.mealPlan || "Breakfast & Dinner");
  const [baseCost, setBaseCost] = useState(existing.baseCost || 20000);
  const [discountType, setDiscountType] = useState(existing.discountType || "percent");
  const [discountValue, setDiscountValue] = useState(existing.discountValue || 0);
  const [gstRate, setGstRate] = useState(existing.gstRate !== undefined ? existing.gstRate : 5);
  const [validTill, setValidTill] = useState(existing.validTill || getTodayDate());
  const [advanceNote, setAdvanceNote] = useState(existing.advanceNote || "Pay online to lock hotel rooms & vehicle.");
  const [adminReply, setAdminReply] = useState(req.adminReply || "");
  const [itinerary, setItinerary] = useState(() =>
    Array.isArray(existing.itinerary) && existing.itinerary.length > 0
      ? existing.itinerary
      : [{ day: 1, title: "Arrival & Check-in", details: "Pickup and transfer to hotel.", stay: "Hotel", meals: "Dinner" }]
  );
  const [inclusionsText, setInclusionsText] = useState(() =>
    (Array.isArray(existing.inclusions) ? existing.inclusions : ["Hotel Stay", "Daily Breakfast & Dinner", "Private Transfers"]).join("\n")
  );
  const [exclusionsText, setExclusionsText] = useState(() =>
    (Array.isArray(existing.exclusions) ? existing.exclusions : ["Airfare / Train Tickets", "Personal Expenses"]).join("\n")
  );

  const pr = calcPlanPricing(baseCost, discountType, discountValue, gstRate);
  const dn = calcDaysNights(startDate, endDate);

  const buildPayload = (statusValue) => ({
    ...req,
    fullName: fullName.trim() || "Traveller",
    mobile: mobile.trim(),
    destinations: destinations.trim(),
    startDate,
    endDate,
    durationLabel: dn ? dn.label : req.durationLabel || "Custom",
    adults: Number(adults) || 2,
    children: Number(children) || 0,
    status: statusValue,
    adminReply: adminReply.trim(),
    customPlan: {
      planTitle: planTitle.trim(),
      destinations: destinations.trim(),
      startDate,
      endDate,
      adults: Number(adults) || 2,
      children: Number(children) || 0,
      hotelDetails: hotelDetails.trim(),
      transportDetails: transportDetails.trim(),
      mealPlan: mealPlan.trim(),
      baseCost: Number(baseCost) || 0,
      discountType,
      discountValue: Number(discountValue) || 0,
      gstRate: Number(gstRate) || 0,
      validTill,
      advanceNote: advanceNote.trim(),
      itinerary: itinerary.map((d, idx) => ({ ...d, day: idx + 1 })),
      inclusions: inclusionsText.split("\n").map((x) => x.trim()).filter(Boolean),
      exclusions: exclusionsText.split("\n").map((x) => x.trim()).filter(Boolean)
    }
  });

  const updateDay = (idx, key, val) => {
    setItinerary((prev) => prev.map((d, i) => (i === idx ? { ...d, [key]: val } : d)));
  };

  return (
    <div className="fixed inset-0 z-[70] bg-[#0f4c5c]/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-4xl w-full max-h-[92vh] overflow-y-auto p-6 sm:p-8 shadow-2xl relative space-y-5 text-xs">
        <button type="button" onClick={onClose} className="absolute top-4 right-4 w-8 h-8 rounded-full bg-[#faf7f2] flex items-center justify-center">
          <IconClose className="w-4 h-4" />
        </button>
        <div>
          <span className="text-[11px] font-bold uppercase text-[#e36414]">Customised Tour Proposal Builder</span>
          <h2 className="text-2xl font-extrabold text-[#0f4c5c]">{req.requestId}</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <input type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Customer Name" className="px-3 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
          <input type="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} placeholder="Customer Mobile" className="px-3 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
          <input type="text" value={planTitle} onChange={(e) => setPlanTitle(e.target.value)} placeholder="Proposal Title" className="px-3 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
          <input type="text" value={destinations} onChange={(e) => setDestinations(e.target.value)} placeholder="Destinations" className="px-3 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="px-3 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
          <input type="date" min={startDate} value={endDate} onChange={(e) => setEndDate(e.target.value)} className="px-3 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
          <input type="number" min={1} value={adults} onChange={(e) => setAdults(e.target.value)} placeholder="Adults" className="px-3 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
          <input type="number" min={0} value={children} onChange={(e) => setChildren(e.target.value)} placeholder="Children" className="px-3 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
          <input type="date" value={validTill} onChange={(e) => setValidTill(e.target.value)} className="px-3 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
          <input type="text" value={hotelDetails} onChange={(e) => setHotelDetails(e.target.value)} placeholder="Hotel Details" className="px-3 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
          <input type="text" value={transportDetails} onChange={(e) => setTransportDetails(e.target.value)} placeholder="Transport Details" className="px-3 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
          <input type="text" value={mealPlan} onChange={(e) => setMealPlan(e.target.value)} placeholder="Meal Plan" className="px-3 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="font-extrabold text-sm text-[#0f4c5c]">Day-by-Day Itinerary ({itinerary.length} Days)</h3>
            <button
              type="button"
              onClick={() => setItinerary((prev) => [...prev, { day: prev.length + 1, title: "", details: "", stay: "", meals: "" }])}
              className="px-3 py-1 rounded-lg bg-[#0f4c5c] text-white font-bold"
            >
              + Add Day
            </button>
          </div>
          {itinerary.map((d, idx) => (
            <div key={idx} className="p-3 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-[#e36414]">Day {idx + 1}</strong>
                {itinerary.length > 1 && (
                  <button type="button" onClick={() => setItinerary((prev) => prev.filter((_, i) => i !== idx))} className="text-red-600 font-bold">Remove</button>
                )}
              </div>
              <input type="text" value={d.title} onChange={(e) => updateDay(idx, "title", e.target.value)} placeholder="Day Title" className="w-full px-3 py-1.5 rounded-lg bg-white border border-[#e8e2d9]" />
              <textarea rows={2} value={d.details} onChange={(e) => updateDay(idx, "details", e.target.value)} placeholder="Day itinerary details..." className="w-full px-3 py-1.5 rounded-lg bg-white border border-[#e8e2d9]" />
              <div className="grid grid-cols-2 gap-2">
                <input type="text" value={d.stay} onChange={(e) => updateDay(idx, "stay", e.target.value)} placeholder="Night Stay" className="px-3 py-1.5 rounded-lg bg-white border border-[#e8e2d9]" />
                <input type="text" value={d.meals} onChange={(e) => updateDay(idx, "meals", e.target.value)} placeholder="Meals" className="px-3 py-1.5 rounded-lg bg-white border border-[#e8e2d9]" />
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="font-bold block mb-1">Inclusions (one per line)</label>
            <textarea rows={3} value={inclusionsText} onChange={(e) => setInclusionsText(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
          </div>
          <div>
            <label className="font-bold block mb-1">Exclusions (one per line)</label>
            <textarea rows={3} value={exclusionsText} onChange={(e) => setExclusionsText(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-[#fff3e8] border border-[#e36414]/30 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="block font-bold">
              Base Cost (₹)
              <input type="number" min={0} value={baseCost} onChange={(e) => setBaseCost(e.target.value)} className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#e8e2d9]" />
            </label>
            <label className="block font-bold">
              Discount Type
              <select value={discountType} onChange={(e) => setDiscountType(e.target.value)} className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#e8e2d9]">
                <option value="percent">Percent (%)</option>
                <option value="flat">Flat (₹)</option>
              </select>
            </label>
            <label className="block font-bold">
              Discount Value
              <input type="number" min={0} value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#e8e2d9]" />
            </label>
            <label className="block font-bold">
              GST (%)
              <input type="number" min={0} max={28} value={gstRate} onChange={(e) => setGstRate(e.target.value)} className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#e8e2d9]" />
            </label>
          </div>
          <div className="flex flex-wrap justify-between items-center font-extrabold text-sm">
            <span>Discount: -{formatINR(pr.discountAmount)} &bull; GST: {formatINR(pr.gstAmount)}</span>
            <span className="text-lg text-[#e36414]">Grand Total: {formatINR(pr.grandTotal)}</span>
          </div>
        </div>

        <input type="text" value={advanceNote} onChange={(e) => setAdvanceNote(e.target.value)} placeholder="Payment / Validity Note" className="w-full px-3.5 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
        <textarea rows={2} value={adminReply} onChange={(e) => setAdminReply(e.target.value)} placeholder="Reply note visible to customer..." className="w-full px-3.5 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />

        <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-[#e8e2d9]">
          <button type="button" onClick={() => printCustomPlanPdf(buildPayload(req.status || "Reviewed"), aboutProfile)} className="px-4 py-2.5 rounded-xl bg-white border border-[#0f4c5c] text-[#0f4c5c] font-bold">
            Print PDF Proposal
          </button>
          <button type="button" onClick={() => onSave(buildPayload("Reviewed"))} className="px-4 py-2.5 rounded-xl bg-[#0f4c5c] text-white font-bold">
            Save Draft
          </button>
          <button type="button" onClick={() => onSave(buildPayload("Plan Sent"))} className="px-5 py-2.5 rounded-xl bg-[#e36414] text-white font-bold">
            Save &amp; Send Plan to Customer
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// TOP-LEVEL COMPONENT: COMPACT FOUNDER PORTRAIT
// ============================================================================
function FounderPortrait({ profile, size = "large" }) {
  const p = profile || DEFAULT_ABOUT_PROFILE;
  const [imgErr, setImgErr] = useState(false);

  useEffect(() => {
    setImgErr(false);
  }, [p.adminPhoto]);

  const initials = String(p.adminName || "U")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");

  const frameCls =
    size === "preview"
      ? "w-24 sm:w-28 aspect-[4/5] rounded-xl shadow-sm ring-2 ring-white overflow-hidden"
      : "w-28 sm:w-32 md:w-36 aspect-[4/5] rounded-2xl shadow-md ring-2 ring-white overflow-hidden";

  return (
    <div className="flex flex-col items-center text-center">
      <div className={`${frameCls} bg-gradient-to-br from-[#0f4c5c] to-[#1a6e82] flex items-center justify-center shrink-0`}>
        {p.adminPhoto && !imgErr ? (
          <img
            src={p.adminPhoto}
            alt={p.adminName || "Founder"}
            onError={() => setImgErr(true)}
            className="w-full h-full object-cover object-top"
          />
        ) : (
          <span className={size === "preview" ? "text-xl font-bold text-white" : "text-2xl sm:text-3xl font-bold text-white"}>
            {initials || "UP"}
          </span>
        )}
      </div>
      <div className={size === "preview" ? "mt-2.5 max-w-xs" : "mt-4 max-w-xl"}>
        <h3 className={size === "preview" ? "text-sm font-extrabold text-[#0f4c5c]" : "text-xl sm:text-2xl font-extrabold text-[#0f4c5c]"}>
          {p.adminName || "Founder"}
        </h3>
        <p className={size === "preview" ? "text-[10px] font-bold uppercase tracking-wider text-[#e36414]" : "text-xs font-bold uppercase tracking-widest text-[#e36414] mt-0.5"}>
          {p.adminRole || "Founder & Lead Travel Planner"} &bull; {p.agencyName || "URAAN Tours & Travels"}
        </p>
        {p.welcomeQuote && size !== "preview" && (
          <p className="mt-2.5 text-sm text-[#0f4c5c]/80 italic leading-relaxed">
            &ldquo;{p.welcomeQuote}&rdquo;
          </p>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// TOP-LEVEL COMPONENT: AUTOMATIC SLIDING HERO BACKGROUND CAROUSEL
// ============================================================================
function HeroCarousel({
  slides,
  settings,
  tagline,
  searchTerm,
  setSearchTerm,
  onPlanCustomTour,
  previewMode = false,
  jumpIndex = null
}) {
  const activeSlides = useMemo(() => {
    const list = Array.isArray(slides) ? slides.filter((s) => s && s.active) : [];
    return list;
  }, [slides]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [manualPaused, setManualPaused] = useState(false);
  const [failedIds, setFailedIds] = useState({});

  const safeIndex = activeSlides.length > 0 ? currentIndex % activeSlides.length : 0;
  const activeSlide = activeSlides[safeIndex] || null;

  useEffect(() => {
    if (jumpIndex !== null && jumpIndex !== undefined && activeSlides.length > 0) {
      setCurrentIndex(jumpIndex % activeSlides.length);
    }
  }, [jumpIndex, activeSlides.length]);

  useEffect(() => {
    if (!settings || !settings.autoSlide || manualPaused) return undefined;
    if (settings.pauseOnHover && isHovered) return undefined;
    if (activeSlides.length <= 1) return undefined;

    const ms = Math.max(2, Number(settings.intervalSec) || 4) * 1000;
    const timer = window.setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % activeSlides.length);
    }, ms);
    return () => window.clearInterval(timer);
  }, [settings && settings.autoSlide, settings && settings.intervalSec, settings && settings.pauseOnHover, isHovered, manualPaused, activeSlides.length]);

  const goPrev = () => {
    if (activeSlides.length <= 1) return;
    setCurrentIndex((prev) => (prev - 1 + activeSlides.length) % activeSlides.length);
  };

  const goNext = () => {
    if (activeSlides.length <= 1) return;
    setCurrentIndex((prev) => (prev + 1) % activeSlides.length);
  };

  const markFailed = (id) => {
    setFailedIds((prev) => (prev[id] ? prev : { ...prev, [id]: true }));
  };

  const badgeText = (activeSlide && activeSlide.badgeText) || tagline || "CURATED JOURNEYS ACROSS INCREDIBLE INDIA";
  const transitionMode = settings && settings.transition === "slide" ? "slide" : "fade";
  const showControls = Boolean(settings && settings.showControls && activeSlides.length > 1);
  const heroTitle =
    settings && typeof settings.heroTitle === "string"
      ? settings.heroTitle
      : DEFAULT_HERO_SETTINGS.heroTitle;
  const heroHighlight =
    settings && typeof settings.heroHighlight === "string"
      ? settings.heroHighlight
      : DEFAULT_HERO_SETTINGS.heroHighlight;
  const heroSubtitle =
    settings && typeof settings.heroSubtitle === "string"
      ? settings.heroSubtitle
      : DEFAULT_HERO_SETTINGS.heroSubtitle;

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (previewMode) return;
    const el = document.getElementById("packages");
    if (el) el.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <header
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className={`relative overflow-hidden flex items-center justify-center bg-[#0c3f47] text-white ${
        previewMode ? "min-h-[250px] sm:min-h-[290px] rounded-2xl" : "min-h-[440px] sm:min-h-[490px] md:min-h-[530px]"
      }`}
    >
      {/* BACKGROUND SLIDE LAYERS */}
      {activeSlides.length === 0 ? (
        <div className="absolute inset-0 bg-gradient-to-br from-[#0e4f58] via-[#136570] to-[#0b3940]" />
      ) : transitionMode === "slide" ? (
        <div
          className="absolute inset-0 flex w-full h-full transition-transform duration-700 ease-out"
          style={{ transform: `translateX(-${safeIndex * 100}%)` }}
        >
          {activeSlides.map((s) => (
            <div
              key={s.id}
              className={`relative w-full h-full shrink-0 bg-gradient-to-br ${s.fallbackClass || "from-[#0e4f58] via-[#136570] to-[#0b3940]"}`}
            >
              {s.imageUrl && !failedIds[s.id] && (
                <img
                  src={s.imageUrl}
                  alt={s.caption || "URAAN destination"}
                  onError={() => markFailed(s.id)}
                  className="w-full h-full object-cover object-center"
                />
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="absolute inset-0 w-full h-full">
          {activeSlides.map((s, idx) => {
            const isActive = idx === safeIndex;
            return (
              <div
                key={s.id}
                className={`absolute inset-0 w-full h-full bg-gradient-to-br ${s.fallbackClass || "from-[#0e4f58] via-[#136570] to-[#0b3940]"} transition-all duration-1000 ease-in-out ${
                  isActive ? "opacity-100 scale-100" : "opacity-0 scale-105 pointer-events-none"
                }`}
              >
                {s.imageUrl && !failedIds[s.id] && (
                  <img
                    src={s.imageUrl}
                    alt={s.caption || "URAAN destination"}
                    onError={() => markFailed(s.id)}
                    className="w-full h-full object-cover object-center"
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* DARK TEAL SCRIM FOR CRISP TEXT LEGIBILITY */}
      <div className="absolute inset-0 bg-gradient-to-b from-[#0e4f58]/70 via-[#0e4f58]/55 to-[#0c3f47]/80 pointer-events-none" />

      {/* COMPACT SIDE SEARCH BAR (TOP-RIGHT ON DESKTOP) */}
      {!previewMode && (
        <form
          onSubmit={handleSearchSubmit}
          className="hidden lg:flex items-center gap-1.5 absolute top-5 right-6 z-20 w-64 xl:w-72 bg-white/95 backdrop-blur-md rounded-full p-1.5 pl-3.5 shadow-lg border border-white/60"
        >
          <svg className="w-3.5 h-3.5 text-[#0f4c5c]/60 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8" />
            <path d="M21 21l-4.35-4.35" />
          </svg>
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search destination..."
            className="flex-1 min-w-0 bg-transparent text-[#0f4c5c] text-xs font-medium focus:outline-none placeholder:text-[#0f4c5c]/50"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm("")}
              aria-label="Clear search"
              className="w-5 h-5 rounded-full text-[#0f4c5c]/60 hover:text-[#e36414] flex items-center justify-center text-xs font-bold shrink-0"
            >
              ×
            </button>
          )}
          <button
            type="submit"
            className="px-3 py-1.5 rounded-full bg-[#e36414] hover:bg-[#c8550e] text-white text-[11px] font-bold whitespace-nowrap transition-colors shrink-0"
          >
            Go
          </button>
        </form>
      )}

      {/* FOREGROUND CONTENT */}
      <div className={`relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center ${previewMode ? "py-8" : "py-14 md:py-20"}`}>
        <span className="inline-block px-4 py-1.5 rounded-full bg-white/15 border border-white/25 text-orange-300 text-[10px] sm:text-xs font-bold uppercase tracking-widest mb-4 backdrop-blur-sm">
          {badgeText}
        </span>
        <h1 className={`${previewMode ? "text-xl sm:text-2xl" : "text-3xl sm:text-5xl"} font-extrabold tracking-tight max-w-4xl mx-auto leading-tight drop-shadow`}>
          {heroTitle}
          {heroTitle && heroHighlight ? " " : ""}
          {heroHighlight && <span className="text-orange-400">{heroHighlight}</span>}
        </h1>
        {heroSubtitle && (
          <p className={`mt-3 text-white/90 max-w-2xl mx-auto drop-shadow-sm ${previewMode ? "text-xs" : "text-sm sm:text-base mt-4"}`}>
            {heroSubtitle}
          </p>
        )}
        {!previewMode && (
          <div className="mt-7 flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={onPlanCustomTour}
              className="px-6 py-3 rounded-xl bg-[#f97316] hover:bg-[#ea580c] text-white text-sm font-bold whitespace-nowrap shadow-lg transition-colors"
            >
              Plan Your Own Tour
            </button>
            <form
              onSubmit={handleSearchSubmit}
              className="flex lg:hidden items-center gap-1.5 w-full max-w-xs bg-white/95 backdrop-blur-md rounded-full p-1.5 pl-3.5 shadow-lg border border-white/60"
            >
              <svg className="w-3.5 h-3.5 text-[#0f4c5c]/60 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="8" />
                <path d="M21 21l-4.35-4.35" />
              </svg>
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search destination..."
                className="flex-1 min-w-0 bg-transparent text-[#0f4c5c] text-xs font-medium focus:outline-none placeholder:text-[#0f4c5c]/50"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm("")}
                  aria-label="Clear search"
                  className="w-5 h-5 rounded-full text-[#0f4c5c]/60 hover:text-[#e36414] flex items-center justify-center text-xs font-bold shrink-0"
                >
                  ×
                </button>
              )}
              <button
                type="submit"
                className="px-3 py-1.5 rounded-full bg-[#e36414] hover:bg-[#c8550e] text-white text-[11px] font-bold whitespace-nowrap transition-colors shrink-0"
              >
                Go
              </button>
            </form>
          </div>
        )}
      </div>

      {/* LEFT / RIGHT ARROWS */}
      {showControls && (
        <>
          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous slide"
            className="absolute left-3 sm:left-5 top-1/2 -translate-y-1/2 z-20 w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-black/30 hover:bg-black/55 text-white border border-white/25 backdrop-blur-sm flex items-center justify-center transition-colors"
          >
            <svg className="w-4 h-4 sm:w-5 sm:h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </button>
          <button
            type="button"
            onClick={goNext}
            aria-label="Next slide"
            className="absolute right-3 sm:right-5 top-1/2 -translate-y-1/2 z-20 w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-black/30 hover:bg-black/55 text-white border border-white/25 backdrop-blur-sm flex items-center justify-center transition-colors"
          >
            <svg className="w-4 h-4 sm:w-5 sm:h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 18l6-6-6-6" />
            </svg>
          </button>
        </>
      )}

      {/* BOTTOM BAR: CAPTION (LEFT), DOTS (CENTER), PLAY/PAUSE (RIGHT) */}
      {activeSlides.length > 0 && (
        <div className="absolute bottom-3 sm:bottom-4 left-0 right-0 z-20 px-4 sm:px-6 flex items-center justify-between gap-2 pointer-events-none">
          <div className="min-w-0">
            {activeSlide && activeSlide.caption && (
              <span className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/35 border border-white/20 backdrop-blur-sm text-[10px] sm:text-[11px] font-semibold text-white/95 truncate max-w-[180px] sm:max-w-xs">
                <span className="w-1.5 h-1.5 rounded-full bg-orange-400 shrink-0" />
                {activeSlide.caption}
              </span>
            )}
          </div>

          {showControls && (
            <div className="pointer-events-auto flex items-center gap-1.5">
              {activeSlides.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setCurrentIndex(idx)}
                  aria-label={`Go to slide ${idx + 1}`}
                  className={`h-2.5 rounded-full transition-all duration-300 ${
                    idx === safeIndex ? "w-7 bg-orange-400" : "w-2.5 bg-white/60 hover:bg-white"
                  }`}
                />
              ))}
            </div>
          )}

          <div className="flex items-center gap-1.5">
            {previewMode && (
              <span className="px-2 py-1 rounded-full bg-black/40 border border-white/20 text-[10px] font-bold text-white">
                Slide {safeIndex + 1} / {activeSlides.length}
              </span>
            )}
            {showControls && (
              <button
                type="button"
                onClick={() => setManualPaused((v) => !v)}
                aria-label={manualPaused ? "Play slideshow" : "Pause slideshow"}
                className="pointer-events-auto w-7 h-7 rounded-full bg-black/35 hover:bg-black/60 border border-white/25 backdrop-blur-sm text-white flex items-center justify-center transition-colors"
              >
                {manualPaused ? (
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                ) : (
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor">
                    <rect x="6" y="5" width="4" height="14" rx="1" />
                    <rect x="14" y="5" width="4" height="14" rx="1" />
                  </svg>
                )}
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

// ============================================================================
// TOP-LEVEL COMPONENT: ADMIN HERO BANNER & SLIDER MANAGER TAB
// ============================================================================
function AdminHeroTab({
  heroSlides,
  setHeroSlides,
  heroSettings,
  setHeroSettings,
  aboutProfile,
  onSyncDoc,
  showToast
}) {
  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState("");
  const [uploadErr, setUploadErr] = useState("");

  const [newUrl, setNewUrl] = useState("");
  const [newCaption, setNewCaption] = useState("");
  const [newBadge, setNewBadge] = useState("");

  const [editingId, setEditingId] = useState("");
  const [editCaption, setEditCaption] = useState("");
  const [editBadge, setEditBadge] = useState("");
  const [editUrl, setEditUrl] = useState("");

  const [confirmReset, setConfirmReset] = useState(false);
  const [previewJump, setPreviewJump] = useState(null);

  const [heroTitleDraft, setHeroTitleDraft] = useState(() =>
    heroSettings && typeof heroSettings.heroTitle === "string"
      ? heroSettings.heroTitle
      : DEFAULT_HERO_SETTINGS.heroTitle
  );
  const [heroHighlightDraft, setHeroHighlightDraft] = useState(() =>
    heroSettings && typeof heroSettings.heroHighlight === "string"
      ? heroSettings.heroHighlight
      : DEFAULT_HERO_SETTINGS.heroHighlight
  );
  const [heroSubtitleDraft, setHeroSubtitleDraft] = useState(() =>
    heroSettings && typeof heroSettings.heroSubtitle === "string"
      ? heroSettings.heroSubtitle
      : DEFAULT_HERO_SETTINGS.heroSubtitle
  );

  useEffect(() => {
    setHeroTitleDraft(
      heroSettings && typeof heroSettings.heroTitle === "string"
        ? heroSettings.heroTitle
        : DEFAULT_HERO_SETTINGS.heroTitle
    );
    setHeroHighlightDraft(
      heroSettings && typeof heroSettings.heroHighlight === "string"
        ? heroSettings.heroHighlight
        : DEFAULT_HERO_SETTINGS.heroHighlight
    );
    setHeroSubtitleDraft(
      heroSettings && typeof heroSettings.heroSubtitle === "string"
        ? heroSettings.heroSubtitle
        : DEFAULT_HERO_SETTINGS.heroSubtitle
    );
  }, [heroSettings && heroSettings.heroTitle, heroSettings && heroSettings.heroHighlight, heroSettings && heroSettings.heroSubtitle]);

  const previewSettings = useMemo(
    () => ({
      ...DEFAULT_HERO_SETTINGS,
      ...heroSettings,
      heroTitle: heroTitleDraft,
      heroHighlight: heroHighlightDraft,
      heroSubtitle: heroSubtitleDraft
    }),
    [heroSettings, heroTitleDraft, heroHighlightDraft, heroSubtitleDraft]
  );

  const activeCount = heroSlides.filter((s) => s.active).length;
  const totalUploadedKB = heroSlides.reduce((sum, s) => sum + (s.source === "upload" ? Number(s.sizeKB || 0) : 0), 0);
  const totalUploadedMB = (totalUploadedKB / 1024).toFixed(2);
  const isStorageHigh = totalUploadedKB > 2560;

  const updateSettings = (patch) => {
    const next = { ...DEFAULT_HERO_SETTINGS, ...heroSettings, ...patch, id: "default" };
    setHeroSettings(next);
    onSyncDoc("heroSettings", "default", next);
  };

  const handleSaveHeroText = (e) => {
    e.preventDefault();
    const cleanTitle = heroTitleDraft.trim();
    const cleanHighlight = heroHighlightDraft.trim();
    if (!cleanTitle && !cleanHighlight) {
      showToast("Please enter a hero headline before saving.", "error");
      return;
    }
    updateSettings({
      heroTitle: cleanTitle,
      heroHighlight: cleanHighlight,
      heroSubtitle: heroSubtitleDraft.trim()
    });
    showToast("Hero headline & subtitle updated!", "success");
  };

  const handleResetHeroText = () => {
    setHeroTitleDraft(DEFAULT_HERO_SETTINGS.heroTitle);
    setHeroHighlightDraft(DEFAULT_HERO_SETTINGS.heroHighlight);
    setHeroSubtitleDraft(DEFAULT_HERO_SETTINGS.heroSubtitle);
    updateSettings({
      heroTitle: DEFAULT_HERO_SETTINGS.heroTitle,
      heroHighlight: DEFAULT_HERO_SETTINGS.heroHighlight,
      heroSubtitle: DEFAULT_HERO_SETTINGS.heroSubtitle
    });
    showToast("Default hero text restored!", "info");
  };

  const handleMultiFileUpload = async (e) => {
    const files = Array.from((e.target && e.target.files) || []);
    if (files.length === 0) return;
    setUploading(true);
    setUploadErr("");
    setUploadMsg("");

    const added = [];
    const errors = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      try {
        const { dataUrl, sizeKB } = await compressHeroImage(f);
        const cleanName = String(f.name || "Hero Banner").replace(/\.(jpe?g|png|webp)$/i, "").replace(/[_-]+/g, " ").trim();
        const slide = {
          id: `hero-up-${Date.now()}-${i}`,
          imageUrl: dataUrl,
          caption: cleanName.slice(0, 40) || "Featured Destination",
          badgeText: "",
          source: "upload",
          active: true,
          sizeKB,
          fallbackClass: "from-[#0e4f58] via-[#136570] to-[#0b3940]",
          createdAt: getTodayDate()
        };
        added.push(slide);
      } catch (err) {
        errors.push(`${f.name}: ${err.message || "Failed"}`);
      }
    }

    if (added.length > 0) {
      setHeroSlides((prev) => [...prev, ...added]);
      added.forEach((s) => onSyncDoc("heroSlides", s.id, s));
      setUploadMsg(`Added ${added.length} banner photo(s) to the front-page carousel!`);
      showToast(`Uploaded ${added.length} hero slide(s)!`, "success");
    }
    if (errors.length > 0) {
      setUploadErr(errors.join(" | "));
    }
    setUploading(false);
    e.target.value = "";
  };

  const handleAddUrlSlide = (e) => {
    e.preventDefault();
    const cleanUrl = newUrl.trim();
    if (!cleanUrl) {
      showToast("Please paste a valid image URL.", "error");
      return;
    }
    const slide = {
      id: `hero-url-${Date.now()}`,
      imageUrl: cleanUrl,
      caption: newCaption.trim(),
      badgeText: newBadge.trim(),
      source: "url",
      active: true,
      sizeKB: 0,
      fallbackClass: "from-[#0e4f58] via-[#136570] to-[#0b3940]",
      createdAt: getTodayDate()
    };
    setHeroSlides((prev) => [...prev, slide]);
    onSyncDoc("heroSlides", slide.id, slide);
    setNewUrl("");
    setNewCaption("");
    setNewBadge("");
    showToast("New URL hero slide added!", "success");
  };

  const handleToggleActive = (slide) => {
    const upd = { ...slide, active: !slide.active };
    setHeroSlides((prev) => prev.map((s) => (s.id === slide.id ? upd : s)));
    onSyncDoc("heroSlides", slide.id, upd);
  };

  const handleMoveSlide = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= heroSlides.length) return;
    setHeroSlides((prev) => {
      const next = [...prev];
      const temp = next[idx];
      next[idx] = next[target];
      next[target] = temp;
      return next;
    });
  };

  const handleDeleteSlide = (id) => {
    setHeroSlides((prev) => prev.filter((s) => s.id !== id));
    showToast("Hero slide deleted.", "info");
  };

  const startEdit = (slide) => {
    setEditingId(slide.id);
    setEditCaption(slide.caption || "");
    setEditBadge(slide.badgeText || "");
    setEditUrl(slide.source === "url" ? slide.imageUrl : "");
  };

  const saveEdit = (slide) => {
    const upd = {
      ...slide,
      caption: editCaption.trim(),
      badgeText: editBadge.trim(),
      imageUrl: editUrl.trim() ? editUrl.trim() : slide.imageUrl,
      source: editUrl.trim() ? "url" : slide.source,
      sizeKB: editUrl.trim() ? 0 : slide.sizeKB
    };
    setHeroSlides((prev) => prev.map((s) => (s.id === slide.id ? upd : s)));
    onSyncDoc("heroSlides", slide.id, upd);
    setEditingId("");
    showToast("Slide updated!", "success");
  };

  const handleReplaceFile = async (slide, e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const { dataUrl, sizeKB } = await compressHeroImage(file);
      const upd = { ...slide, imageUrl: dataUrl, source: "upload", sizeKB };
      setHeroSlides((prev) => prev.map((s) => (s.id === slide.id ? upd : s)));
      onSyncDoc("heroSlides", slide.id, upd);
      setEditingId("");
      showToast("Slide photo replaced!", "success");
    } catch (err) {
      showToast(err.message || "Could not replace image.", "error");
    } finally {
      e.target.value = "";
    }
  };

  const handleResetDefaults = () => {
    setHeroSlides(INITIAL_HERO_SLIDES);
    const nextSettings = {
      ...DEFAULT_HERO_SETTINGS,
      ...heroSettings,
      heroTitle: heroTitleDraft,
      heroHighlight: heroHighlightDraft,
      heroSubtitle: heroSubtitleDraft,
      id: "default"
    };
    setHeroSettings(nextSettings);
    INITIAL_HERO_SLIDES.forEach((s) => onSyncDoc("heroSlides", s.id, s));
    onSyncDoc("heroSettings", "default", nextSettings);
    setConfirmReset(false);
    showToast("Default 5 India hero slides restored!", "success");
  };

  return (
    <div className="space-y-6 text-xs">
      {/* LIVE HERO PREVIEW */}
      <div className="bg-white rounded-3xl border border-[#e8e2d9] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-widest text-[#e36414]">Live Front-Page Preview</span>
            <h3 className="text-base font-extrabold text-[#0f4c5c]">Automatic Sliding Hero Carousel</h3>
          </div>
          <span className="px-3 py-1 rounded-full bg-[#faf7f2] border border-[#e8e2d9] font-bold text-[#0f4c5c]">
            {activeCount} Active / {heroSlides.length} Total Slides
          </span>
        </div>
        <HeroCarousel
          slides={heroSlides}
          settings={previewSettings}
          tagline={aboutProfile.tagline}
          searchTerm=""
          setSearchTerm={() => {}}
          onPlanCustomTour={() => {}}
          previewMode={true}
          jumpIndex={previewJump}
        />
      </div>

      {/* HERO HEADLINE & SUBTITLE EDITOR */}
      <form onSubmit={handleSaveHeroText} className="bg-white rounded-3xl border border-[#e8e2d9] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-extrabold text-[#0f4c5c]">Hero Headline &amp; Subtitle</h3>
            <p className="text-[#0f4c5c]/65">Edit the main text shown over the front-page sliding banner. Live preview updates as you type.</p>
          </div>
          <button
            type="button"
            onClick={handleResetHeroText}
            className="px-3 py-1.5 rounded-lg bg-[#faf7f2] border border-[#e8e2d9] font-bold hover:border-[#e36414] hover:text-[#e36414]"
          >
            Reset Default Text
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="block space-y-1 font-bold text-[#0f4c5c]">
            <span>Main Headline (White Text)</span>
            <input
              type="text"
              value={heroTitleDraft}
              onChange={(e) => setHeroTitleDraft(e.target.value)}
              placeholder="Explore Incredible India With"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] font-medium"
            />
          </label>
          <label className="block space-y-1 font-bold text-[#0f4c5c]">
            <span>Highlighted Accent Text (Orange)</span>
            <input
              type="text"
              value={heroHighlightDraft}
              onChange={(e) => setHeroHighlightDraft(e.target.value)}
              placeholder="Warmth & Clarity"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] font-medium text-[#e36414]"
            />
          </label>
        </div>

        <label className="block space-y-1 font-bold text-[#0f4c5c]">
          <span>Subtitle Text (Optional)</span>
          <textarea
            rows={2}
            value={heroSubtitleDraft}
            onChange={(e) => setHeroSubtitleDraft(e.target.value)}
            placeholder="Handpicked hill stations, coastal escapes, heritage palaces..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] font-medium"
          />
        </label>

        <div className="flex justify-end">
          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-[#e36414] hover:bg-[#c8550e] text-white font-bold shadow-sm"
          >
            Save Hero Text
          </button>
        </div>
      </form>

      {/* AUTO-SLIDE SETTINGS */}
      <div className="bg-white rounded-3xl border border-[#e8e2d9] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-extrabold text-[#0f4c5c]">Auto-Slide Settings</h3>
          {confirmReset ? (
            <div className="flex items-center gap-2">
              <span className="text-red-700 font-bold">Restore 5 default slides?</span>
              <button type="button" onClick={handleResetDefaults} className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-bold">Yes, Reset</button>
              <button type="button" onClick={() => setConfirmReset(false)} className="px-3 py-1.5 rounded-lg bg-[#faf7f2] border border-[#e8e2d9] font-bold">Cancel</button>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmReset(true)} className="px-3 py-1.5 rounded-lg bg-[#faf7f2] border border-[#e8e2d9] font-bold hover:border-red-400 hover:text-red-600">
              Reset Default Slides
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 items-center">
          <label className="flex items-center gap-2.5 p-3 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] font-bold cursor-pointer">
            <input type="checkbox" checked={Boolean(heroSettings.autoSlide)} onChange={(e) => updateSettings({ autoSlide: e.target.checked })} className="accent-[#e36414] w-4 h-4" />
            Auto-Slide ON / OFF
          </label>
          <label className="flex items-center gap-2.5 p-3 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] font-bold cursor-pointer">
            <input type="checkbox" checked={Boolean(heroSettings.pauseOnHover)} onChange={(e) => updateSettings({ pauseOnHover: e.target.checked })} className="accent-[#e36414] w-4 h-4" />
            Pause on Mouse Hover
          </label>
          <label className="flex items-center gap-2.5 p-3 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] font-bold cursor-pointer">
            <input type="checkbox" checked={Boolean(heroSettings.showControls)} onChange={(e) => updateSettings({ showControls: e.target.checked })} className="accent-[#e36414] w-4 h-4" />
            Show Arrows &amp; Dots
          </label>
          <div className="flex items-center gap-2 p-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]">
            <span className="font-bold">Style:</span>
            <select value={heroSettings.transition || "fade"} onChange={(e) => updateSettings({ transition: e.target.value })} className="flex-1 px-2 py-1 rounded-lg bg-white border border-[#e8e2d9] font-bold">
              <option value="fade">Cross-Fade</option>
              <option value="slide">Horizontal Slide</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-[#0f4c5c] mr-1">Slide Interval:</span>
          {[2, 3, 4, 5, 6, 8, 10].map((sec) => (
            <button
              key={sec}
              type="button"
              onClick={() => updateSettings({ intervalSec: sec })}
              className={`px-3 py-1.5 rounded-lg font-bold border ${
                Number(heroSettings.intervalSec) === sec ? "bg-[#0f4c5c] text-white border-[#0f4c5c]" : "bg-white border-[#e8e2d9] hover:border-[#e36414]"
              }`}
            >
              {sec}s
            </button>
          ))}
        </div>
      </div>

      {/* UPLOAD & ADD SLIDE */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white rounded-3xl border border-[#e8e2d9] p-6 space-y-3">
          <h3 className="text-base font-extrabold text-[#0f4c5c]">Upload Background Photo(s) from Device</h3>
          <p className="text-[#0f4c5c]/70">
            Select one or multiple landscape photos (recommended 16:9 ratio). Images are auto-compressed to max 1280px JPEG for fast loading.
          </p>
          <label className="flex flex-col items-center justify-center p-6 rounded-2xl border-2 border-dashed border-[#0f4c5c]/30 bg-[#faf7f2] hover:border-[#e36414] hover:bg-[#fff3e8]/40 transition-colors cursor-pointer text-center gap-2">
            <svg className="w-8 h-8 text-[#e36414]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
            <span className="font-extrabold text-[#0f4c5c]">
              {uploading ? "Compressing & Adding Photos..." : "Click to Upload JPG, PNG, or WebP (Multiple Allowed)"}
            </span>
            <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={handleMultiFileUpload} className="hidden" />
          </label>
          {uploadMsg && <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">{uploadMsg}</div>}
          {uploadErr && <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 font-semibold">{uploadErr}</div>}

          <div className="p-3 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] space-y-1">
            <div className="flex justify-between font-bold text-[#0f4c5c]">
              <span>Uploaded Photos Storage</span>
              <span>{totalUploadedKB < 1024 ? `${totalUploadedKB} KB` : `${totalUploadedMB} MB`}</span>
            </div>
            <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
              <div
                className={`h-full rounded-full ${isStorageHigh ? "bg-amber-500" : "bg-[#0f4c5c]"}`}
                style={{ width: `${Math.min(100, Math.round((totalUploadedKB / 3072) * 100))}%` }}
              />
            </div>
            {isStorageHigh && (
              <p className="text-[10px] text-amber-800 font-semibold pt-0.5">
                Tip: Uploaded data exceeds 2.5 MB. Consider removing unused uploads or using HTTPS image URLs for unlimited slides.
              </p>
            )}
          </div>
        </div>

        <form onSubmit={handleAddUrlSlide} className="bg-white rounded-3xl border border-[#e8e2d9] p-6 space-y-3">
          <h3 className="text-base font-extrabold text-[#0f4c5c]">Or Add via Image URL</h3>
          <input
            type="url"
            required
            value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
            placeholder="Image URL (https://images.unsplash.com/...)"
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]"
          />
          <input
            type="text"
            value={newCaption}
            onChange={(e) => setNewCaption(e.target.value)}
            placeholder="Place Name / Caption (e.g., Kashmir Dal Lake)"
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]"
          />
          <input
            type="text"
            value={newBadge}
            onChange={(e) => setNewBadge(e.target.value)}
            placeholder="Top Badge Text (optional)"
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]"
          />
          {newUrl.trim() && (
            <div className="h-24 rounded-xl overflow-hidden bg-slate-100 border border-[#e8e2d9]">
              <img src={newUrl.trim()} alt="Preview" onError={(e) => { e.currentTarget.style.display = "none"; }} className="w-full h-full object-cover" />
            </div>
          )}
          <button type="submit" className="w-full py-3 rounded-xl bg-[#e36414] hover:bg-[#c8550e] text-white font-bold">
            + Add Slide to Carousel
          </button>
          <p className="text-[10px] text-[#0f4c5c]/65 leading-relaxed">
            <strong>Sync Note:</strong> In <em>Local Mode</em>, uploaded photos are saved in this browser only. To show them across all customer phones, connect Firebase in <strong>Database (Firebase)</strong> and click <strong>Push Local → Cloud</strong>.
          </p>
        </form>
      </div>

      {/* MANAGE ALL SLIDES */}
      <div className="space-y-3">
        <h3 className="text-base font-extrabold text-[#0f4c5c]">Manage All Slides ({heroSlides.length})</h3>
        {heroSlides.length === 0 ? (
          <div className="bg-white rounded-2xl border border-[#e8e2d9] p-8 text-center text-[#0f4c5c]/70">
            No slides added. The front-page hero will display a clean teal gradient until you upload or add a slide.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {heroSlides.map((s, idx) => {
              const isEditing = editingId === s.id;
              const activeIdx = heroSlides.filter((x) => x.active).findIndex((x) => x.id === s.id);
              return (
                <div key={s.id} className={`bg-white rounded-2xl border overflow-hidden shadow-sm flex flex-col ${s.active ? "border-[#e8e2d9]" : "border-slate-300 opacity-75"}`}>
                  <div className={`relative aspect-video bg-gradient-to-br ${s.fallbackClass || "from-[#0e4f58] to-[#0b3940]"}`}>
                    {s.imageUrl && (
                      <img src={s.imageUrl} alt={s.caption || "Slide"} onError={(e) => { e.currentTarget.style.display = "none"; }} className="w-full h-full object-cover" />
                    )}
                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-black/55 text-white text-[10px] font-bold">
                      #{idx + 1}
                    </span>
                    <span className={`absolute top-2 right-2 px-2 py-0.5 rounded-full text-[10px] font-bold ${s.source === "upload" ? "bg-[#e36414] text-white" : "bg-white/90 text-[#0f4c5c]"}`}>
                      {s.source === "upload" ? `Uploaded • ${s.sizeKB || 0} KB` : "URL"}
                    </span>
                  </div>

                  <div className="p-3.5 space-y-2.5 flex-1 flex flex-col justify-between">
                    {isEditing ? (
                      <div className="space-y-2">
                        <input type="text" value={editCaption} onChange={(e) => setEditCaption(e.target.value)} placeholder="Caption / Place Name" className="w-full px-2.5 py-1.5 rounded-lg bg-[#faf7f2] border border-[#e8e2d9]" />
                        <input type="text" value={editBadge} onChange={(e) => setEditBadge(e.target.value)} placeholder="Top Badge Text" className="w-full px-2.5 py-1.5 rounded-lg bg-[#faf7f2] border border-[#e8e2d9]" />
                        <input type="text" value={editUrl} onChange={(e) => setEditUrl(e.target.value)} placeholder="Replace with URL (optional)" className="w-full px-2.5 py-1.5 rounded-lg bg-[#faf7f2] border border-[#e8e2d9]" />
                        <div className="flex flex-wrap gap-1.5">
                          <label className="px-2.5 py-1 rounded-lg bg-[#0f4c5c] text-white font-bold cursor-pointer">
                            Replace File
                            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => handleReplaceFile(s, e)} className="hidden" />
                          </label>
                          <button type="button" onClick={() => saveEdit(s)} className="px-2.5 py-1 rounded-lg bg-[#e36414] text-white font-bold">Save</button>
                          <button type="button" onClick={() => setEditingId("")} className="px-2.5 py-1 rounded-lg bg-[#faf7f2] border border-[#e8e2d9] font-bold">Cancel</button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-0.5">
                        <p className="font-extrabold text-[#0f4c5c] truncate">{s.caption || "Untitled Slide"}</p>
                        <p className="text-[10px] text-[#0f4c5c]/65 truncate">{s.badgeText || "Default agency tagline"}</p>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#e8e2d9]">
                      <button type="button" disabled={idx === 0} onClick={() => handleMoveSlide(idx, -1)} aria-label="Move slide left" className="px-2 py-1 rounded-lg bg-[#faf7f2] border border-[#e8e2d9] font-bold disabled:opacity-40">←</button>
                      <button type="button" disabled={idx === heroSlides.length - 1} onClick={() => handleMoveSlide(idx, 1)} aria-label="Move slide right" className="px-2 py-1 rounded-lg bg-[#faf7f2] border border-[#e8e2d9] font-bold disabled:opacity-40">→</button>
                      <button type="button" onClick={() => handleToggleActive(s)} className={`px-2.5 py-1 rounded-lg font-bold ${s.active ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-700"}`}>
                        {s.active ? "Active" : "Hidden"}
                      </button>
                      {s.active && (
                        <button type="button" onClick={() => setPreviewJump(activeIdx)} className="px-2 py-1 rounded-lg bg-[#fff3e8] text-[#e36414] font-bold">
                          Preview
                        </button>
                      )}
                      <button type="button" onClick={() => startEdit(s)} className="px-2 py-1 rounded-lg bg-[#faf7f2] border border-[#e8e2d9] font-bold">Edit</button>
                      <button type="button" onClick={() => handleDeleteSlide(s.id)} className="px-2 py-1 rounded-lg bg-red-100 text-red-700 font-bold ml-auto">Delete</button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// TOP-LEVEL COMPONENT: ADMIN PACKAGES TAB
// ============================================================================
function AdminPackagesTab({ packages, setPackages, onSyncDoc, showToast }) {
  const [editingId, setEditingId] = useState(null);
  const [title, setTitle] = useState("");
  const [destination, setDestination] = useState("");
  const [category, setCategory] = useState("Hills");
  const [duration, setDuration] = useState("3N / 4D");
  const [mrp, setMrp] = useState(12000);
  const [discountPercent, setDiscountPercent] = useState(10);
  const [image, setImage] = useState("");

  const resetForm = () => {
    setEditingId(null);
    setTitle("");
    setDestination("");
    setCategory("Hills");
    setDuration("3N / 4D");
    setMrp(12000);
    setDiscountPercent(10);
    setImage("");
  };

  const handleEdit = (p) => {
    setEditingId(p.id);
    setTitle(p.title || "");
    setDestination(p.destination || "");
    setCategory(p.category || "Hills");
    setDuration(p.duration || "3N / 4D");
    setMrp(p.mrp || 10000);
    setDiscountPercent(p.discountPercent ?? 0);
    setImage(p.image || "");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleUpload = async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 640, 0.65);
      setImage(dataUrl);
      showToast("Package image compressed & ready!", "success");
    } catch (err) {
      showToast("Image upload failed.", "error");
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (editingId) {
      const existing = packages.find((x) => x.id === editingId) || {};
      const updated = {
        ...existing,
        id: editingId,
        title: title.trim(),
        destination: destination.trim(),
        category,
        duration: duration.trim(),
        mrp: Number(mrp) || 10000,
        discountPercent: Math.min(80, Math.max(0, Number(discountPercent) || 0)),
        image: image.trim() || existing.image || "https://images.unsplash.com/photo-1506461883276-594a12b11cf3?auto=format&fit=crop&w=900&q=80",
      };
      setPackages((prev) => prev.map((x) => (x.id === editingId ? updated : x)));
      onSyncDoc("packages", editingId, updated);
      resetForm();
      showToast("Package updated successfully!", "success");
    } else {
      const pkg = {
        id: "pkg-" + Date.now(),
        title: title.trim(),
        destination: destination.trim(),
        category,
        duration: duration.trim(),
        mrp: Number(mrp) || 10000,
        discountPercent: Math.min(80, Math.max(0, Number(discountPercent) || 0)),
        rating: 4.8,
        active: true,
        image: image.trim() || "https://images.unsplash.com/photo-1506461883276-594a12b11cf3?auto=format&fit=crop&w=900&q=80",
        inclusions: ["Handpicked Hotel Stay", "Daily Breakfast", "Private Transfers"],
        itinerary: ["Day 1: Arrival & check-in.", "Day 2: Guided sightseeing.", "Final Day: Departure."]
      };
      setPackages((prev) => [pkg, ...prev]);
      onSyncDoc("packages", pkg.id, pkg);
      resetForm();
      showToast("Package added to storefront!", "success");
    }
  };

  return (
    <div className="space-y-6 text-xs">
      <form onSubmit={handleSubmit} className="bg-white rounded-3xl border border-[#e8e2d9] p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-extrabold text-[#0f4c5c]">
            {editingId ? "Edit Package" : "Add New Package"}
          </h3>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="px-3 py-1 rounded-lg bg-slate-200 text-slate-700 font-bold"
            >
              Cancel Edit
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <input type="text" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Package Title" className="px-3 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
          <input type="text" required value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="Destination" className="px-3 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="px-3 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]">
            <option>Hills</option>
            <option>Beach</option>
            <option>Heritage</option>
            <option>Spiritual</option>
          </select>
          <input type="text" required value={duration} onChange={(e) => setDuration(e.target.value)} placeholder="Duration (e.g., 3N / 4D)" className="px-3 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
          <input type="number" min={500} required value={mrp} onChange={(e) => setMrp(e.target.value)} placeholder="MRP (₹)" className="px-3 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
          <input type="number" min={0} max={80} value={discountPercent} onChange={(e) => setDiscountPercent(e.target.value)} placeholder="Discount %" className="px-3 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
        </div>
        <div className="flex flex-wrap gap-3 items-center">
          <input type="text" value={image} onChange={(e) => setImage(e.target.value)} placeholder="Image URL (or upload file)" className="flex-1 px-3 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
          <label className="px-4 py-2 rounded-xl bg-[#0f4c5c] text-white font-bold cursor-pointer">
            Upload Image
            <input type="file" accept="image/*" onChange={handleUpload} className="hidden" />
          </label>
          <button type="submit" className="px-5 py-2 rounded-xl bg-[#e36414] text-white font-bold">
            {editingId ? "Save Changes" : "+ Add Package"}
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {packages.map((p) => {
          const pr = calcPackagePricing(p.mrp, p.discountPercent, 1);
          return (
            <div key={p.id} className="bg-white rounded-2xl border border-[#e8e2d9] p-4 space-y-2">
              <div className="flex justify-between gap-2">
                <strong className="text-sm text-[#0f4c5c]">{p.title}</strong>
                <span className="text-[#e36414] font-bold">{p.discountPercent}% OFF</span>
              </div>
              <p className="text-[#0f4c5c]/70">MRP: {formatINR(p.mrp)} → Final: <strong>{formatINR(pr.unitFinal)}</strong></p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="number"
                  min={0}
                  max={80}
                  value={p.discountPercent}
                  onChange={(e) => {
                    const val = Math.min(80, Math.max(0, Number(e.target.value) || 0));
                    const updated = { ...p, discountPercent: val };
                    setPackages((prev) => prev.map((x) => (x.id === p.id ? updated : x)));
                    onSyncDoc("packages", p.id, updated);
                  }}
                  className="w-16 px-2 py-1 rounded-lg bg-[#faf7f2] border border-[#e8e2d9]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const updated = { ...p, active: !p.active };
                    setPackages((prev) => prev.map((x) => (x.id === p.id ? updated : x)));
                    onSyncDoc("packages", p.id, updated);
                  }}
                  className={`px-3 py-1 rounded-lg font-bold ${p.active ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-700"}`}
                >
                  {p.active ? "Active" : "Hidden"}
                </button>
                <button
                  type="button"
                  onClick={() => handleEdit(p)}
                  className="px-3 py-1 rounded-lg bg-blue-100 text-blue-700 font-bold ml-auto"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (editingId === p.id) resetForm();
                    setPackages((prev) => prev.filter((x) => x.id !== p.id));
                    showToast("Package deleted.", "info");
                  }}
                  className="px-3 py-1 rounded-lg bg-red-100 text-red-700 font-bold"
                >
                  Delete
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================================
// TOP-LEVEL COMPONENT: ADMIN PORTAL VIEW
// ============================================================================
function AdminPortalView({
  adminSession,
  setAdminSession,
  admins,
  setAdmins,
  packages,
  setPackages,
  bookings,
  setBookings,
  retailers,
  setRetailers,
  customRequests,
  setCustomRequests,
  aboutProfile,
  setAboutProfile,
  notes,
  setNotes,
  heroSlides,
  setHeroSlides,
  heroSettings,
  setHeroSettings,
  fbConfig,
  setFbConfig,
  syncLogs,
  onPushAll,
  onPullAll,
  onSyncDoc,
  onPreviewAbout,
  onExportBackup,
  onImportBackup,
  showToast
}) {
  const [tab, setTab] = useState("bookings");
  const [reqFilter, setReqFilter] = useState("All");
  const [builderReq, setBuilderReq] = useState(null);

  const currentAdmin = useMemo(
    () => admins.find((a) => String(a.email || "").toLowerCase() === String(adminSession || "").toLowerCase()) || admins[0],
    [admins, adminSession]
  );

  if (!adminSession) {
    return (
      <AdminAuth
        aboutProfile={aboutProfile}
        admins={admins}
        setAdmins={setAdmins}
        onLoginSuccess={(email) => setAdminSession(email)}
        onSyncDoc={onSyncDoc}
        showToast={showToast}
      />
    );
  }

  const totalRevenue = bookings.filter((b) => b.status !== "Cancelled").reduce((sum, b) => sum + Number(b.totalAmount || 0), 0);
  const pendingReqCount = customRequests.filter((r) => r.status === "Pending" || r.status === "Revision Requested").length;
  const filteredRequests = reqFilter === "All" ? customRequests : customRequests.filter((r) => r.status === reqFilter);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-xs font-bold uppercase tracking-widest text-[#e36414]">Operations Control</span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0f4c5c]">URAAN Admin Portal</h1>
          {currentAdmin && (
            <p className="text-xs text-[#0f4c5c]/70 mt-0.5">
              Signed in as <strong>{currentAdmin.name}</strong> ({currentAdmin.role})
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setTab("hero")} className="px-3 py-2 rounded-xl bg-[#0f4c5c] text-white hover:bg-[#e36414] text-xs font-bold">
            Hero Banner &amp; Text
          </button>
          <button type="button" onClick={() => setTab("about")} className="px-3 py-2 rounded-xl bg-[#fff3e8] border border-[#e36414]/40 text-[#e36414] hover:bg-[#e36414] hover:text-white text-xs font-bold">
            Change Logo
          </button>
          <button type="button" onClick={onPreviewAbout} className="px-3 py-2 rounded-xl bg-white border border-[#e8e2d9] text-[#0f4c5c] text-xs font-bold">
            Preview About Us
          </button>
          <button
            type="button"
            onClick={() => {
              setAdminSession("");
              showToast("Logged out of Admin Portal.", "info");
            }}
            className="px-3 py-2 rounded-xl bg-red-100 text-red-700 text-xs font-bold"
          >
            Logout
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-[#e8e2d9]"><p className="text-[11px] font-bold text-[#0f4c5c]/60">Packages</p><p className="text-2xl font-extrabold">{packages.length}</p></div>
        <div className="bg-white p-4 rounded-2xl border border-[#e8e2d9]"><p className="text-[11px] font-bold text-[#0f4c5c]/60">Bookings</p><p className="text-2xl font-extrabold">{bookings.length}</p></div>
        <div className="bg-white p-4 rounded-2xl border border-[#e8e2d9]"><p className="text-[11px] font-bold text-[#0f4c5c]/60">Revenue</p><p className="text-2xl font-extrabold text-emerald-700">{formatINR(totalRevenue)}</p></div>
        <div className="bg-white p-4 rounded-2xl border border-[#e8e2d9]"><p className="text-[11px] font-bold text-[#0f4c5c]/60">Pending Plans</p><p className="text-2xl font-extrabold text-[#e36414]">{pendingReqCount}</p></div>
        <div className="bg-white p-4 rounded-2xl border border-[#e8e2d9]"><p className="text-[11px] font-bold text-[#0f4c5c]/60">Retailers</p><p className="text-2xl font-extrabold">{retailers.length}</p></div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#e8e2d9] pb-3">
        {[
          { id: "bookings", label: "Bookings" },
          { id: "packages", label: "Packages & Discounts" },
          { id: "retailers", label: "Retailers" },
          { id: "custom", label: `Custom Requests & Plans (${pendingReqCount})` },
          { id: "hero", label: `Hero Banner (${heroSlides.filter((s) => s.active).length})` },
          { id: "about", label: "About & Notes" },
          { id: "database", label: "Database (Firebase)" }
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 rounded-xl text-xs font-bold ${tab === t.id ? "bg-[#0f4c5c] text-white" : "bg-white text-[#0f4c5c] border border-[#e8e2d9]"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: BOOKINGS */}
      {tab === "bookings" && (
        <div className="bg-white rounded-2xl border border-[#e8e2d9] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#faf7f2] border-b border-[#e8e2d9]">
              <tr>
                <th className="p-3.5">Ticket</th>
                <th className="p-3.5">Customer</th>
                <th className="p-3.5">Package</th>
                <th className="p-3.5">Total</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e8e2d9]">
              {bookings.map((b) => (
                <tr key={b.id}>
                  <td className="p-3.5 font-bold">{b.bookingCode}</td>
                  <td className="p-3.5">{b.customerName}<br /><span className="text-[#0f4c5c]/60">+91 {b.customerMobile}</span></td>
                  <td className="p-3.5">{b.packageTitle}</td>
                  <td className="p-3.5 font-bold">{formatINR(b.totalAmount)}</td>
                  <td className="p-3.5">
                    <select
                      value={b.status}
                      onChange={(e) => {
                        const st = e.target.value;
                        setBookings((prev) => prev.map((x) => (x.id === b.id ? { ...x, status: st } : x)));
                        onSyncDoc("bookings", b.id, { ...b, status: st });
                        showToast(`Booking ${b.bookingCode} marked ${st}.`, "success");
                      }}
                      className="px-2 py-1 rounded-lg bg-[#faf7f2] border border-[#e8e2d9] font-bold"
                    >
                      <option>Confirmed</option>
                      <option>Pending</option>
                      <option>Cancelled</option>
                    </select>
                  </td>
                  <td className="p-3.5 text-right">
                    <button type="button" onClick={() => printTaxInvoicePdf(b, aboutProfile)} className="px-3 py-1.5 rounded-lg bg-[#0f4c5c] text-white font-bold">
                      PDF Invoice
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 2: PACKAGES */}
      {tab === "packages" && (
        <AdminPackagesTab packages={packages} setPackages={setPackages} onSyncDoc={onSyncDoc} showToast={showToast} />
      )}

      {/* TAB 3: RETAILERS */}
      {tab === "retailers" && (
        <div className="space-y-3">
          {retailers.map((r) => (
            <div key={r.id} className="bg-white rounded-2xl border border-[#e8e2d9] p-5 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div>
                <p className="text-sm font-extrabold text-[#0f4c5c]">{r.agencyName}</p>
                <p className="text-[#0f4c5c]/70">+91 {r.mobile} • Wallet: <strong className="text-emerald-700">{formatINR(r.walletBalance)}</strong> • Commission: <strong>{r.commissionPercent}%</strong></p>
              </div>
              <div className="flex flex-wrap gap-2 items-center">
                <button
                  type="button"
                  onClick={() => {
                    const updated = { ...r, approved: !r.approved };
                    setRetailers((prev) => prev.map((x) => (x.id === r.id ? updated : x)));
                    onSyncDoc("retailers", r.id, updated);
                  }}
                  className={`px-3 py-1.5 rounded-lg font-bold ${r.approved ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}
                >
                  {r.approved ? "Approved" : "Suspended"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const updated = { ...r, walletBalance: Number(r.walletBalance || 0) + 10000 };
                    setRetailers((prev) => prev.map((x) => (x.id === r.id ? updated : x)));
                    onSyncDoc("retailers", r.id, updated);
                    showToast("Added ₹10,000 to wallet.", "success");
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#0f4c5c] text-white font-bold"
                >
                  + ₹10,000 Wallet
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 4: CUSTOM REQUESTS & PLANS */}
      {tab === "custom" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
              {["All", "Pending", "Revision Requested", "Plan Sent", "Confirmed", "Closed"].map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setReqFilter(f)}
                  className={`px-3 py-1.5 rounded-full border ${reqFilter === f ? "bg-[#0f4c5c] text-white border-[#0f4c5c]" : "bg-white border-[#e8e2d9]"}`}
                >
                  {f}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() =>
                setBuilderReq({
                  id: "req-" + Date.now(),
                  requestId: generateRequestId(),
                  fullName: "Walk-In Traveller",
                  mobile: "9830012345",
                  pickupCity: "Kolkata",
                  destinations: "Shimla & Manali",
                  startDate: getTodayDate(),
                  endDate: getTodayDate(),
                  durationLabel: "3N / 4D",
                  adults: 2,
                  children: 0,
                  status: "Plan Sent",
                  adminReply: "",
                  customPlan: {
                    planTitle: "Custom Holiday Proposal",
                    destinations: "Shimla & Manali",
                    startDate: getTodayDate(),
                    endDate: getTodayDate(),
                    adults: 2,
                    children: 0,
                    hotelDetails: "3-Star Boutique Hotels",
                    transportDetails: "Private AC SUV",
                    mealPlan: "Breakfast & Dinner",
                    baseCost: 22000,
                    discountType: "percent",
                    discountValue: 10,
                    gstRate: 5,
                    validTill: getTodayDate(),
                    itinerary: [{ day: 1, title: "Arrival & Sightseeing", details: "Pickup and hotel check-in.", stay: "Hotel", meals: "Dinner" }],
                    inclusions: ["Hotel Stay", "Breakfast & Dinner", "Private Cab"],
                    exclusions: ["Airfare / Train"]
                  }
                })
              }
              className="px-4 py-2 rounded-xl bg-[#e36414] text-white text-xs font-bold"
            >
              + Create Custom Plan Proposal
            </button>
          </div>
          {filteredRequests.map((r) => (
            <div key={r.id} className="bg-white rounded-2xl border border-[#e8e2d9] p-5 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-[#0f4c5c]/60 mr-2">{r.requestId}</span>
                  <StatusBadge status={r.status} />
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setBuilderReq(r)} className="px-3 py-1.5 rounded-lg bg-[#e36414] text-white font-bold">
                    {r.customPlan ? "Edit Custom Plan" : "Build Custom Plan"}
                  </button>
                  {r.customPlan && (
                    <button type="button" onClick={() => printCustomPlanPdf(r, aboutProfile)} className="px-3 py-1.5 rounded-lg bg-[#0f4c5c] text-white font-bold">
                      PDF Proposal
                    </button>
                  )}
                  <select
                    value={r.status}
                    onChange={(e) => {
                      const nextStatus = e.target.value;
                      const upd = { ...r, status: nextStatus };
                      setCustomRequests((prev) => prev.map((x) => (x.id === r.id ? upd : x)));
                      onSyncDoc("customRequests", r.id, upd);
                      showToast(`Request ${r.requestId} marked ${nextStatus}.`, "success");
                    }}
                    className="px-2 py-1 rounded-lg bg-[#faf7f2] border border-[#e8e2d9] font-bold"
                  >
                    <option>Pending</option>
                    <option>Reviewed</option>
                    <option>Revision Requested</option>
                    <option>Plan Sent</option>
                    <option>Confirmed</option>
                    <option>Closed</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomRequests((prev) => prev.filter((x) => x.id !== r.id));
                      showToast(`Deleted request ${r.requestId}.`, "info");
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-red-100 text-red-700 font-bold"
                  >
                    Delete
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[#0f4c5c]/80 pt-1">
                <div>
                  <strong className="text-[#0f4c5c]">{r.fullName}</strong> &bull; +91 {r.mobile}
                  <div className="text-[11px]">{r.pickupCity ? `${r.pickupCity} → ` : ""}{r.destinations}</div>
                </div>
                <div className="md:text-right text-[11px]">
                  <div>{r.startDate} to {r.endDate} ({r.durationLabel || "Custom"})</div>
                  <div>{r.adults || 2} Adult(s){r.children ? `, ${r.children} Child(ren)` : ""}</div>
                </div>
              </div>
              {r.notes && (
                <p className="text-[11px] text-[#0f4c5c]/70 bg-[#faf7f2] rounded-xl p-2.5 border border-[#e8e2d9]">
                  <strong>Customer Note:</strong> {r.notes}
                </p>
              )}
              {r.revisionNote && (
                <p className="text-[11px] text-amber-900 bg-amber-50 rounded-xl p-2.5 border border-amber-200">
                  <strong>Revision Requested:</strong> {r.revisionNote}
                </p>
              )}
              {r.adminReply && (
                <p className="text-[11px] text-emerald-900 bg-emerald-50 rounded-xl p-2.5 border border-emerald-200">
                  <strong>Admin Reply:</strong> {r.adminReply}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <a href={`tel:${String(r.mobile || "").replace(/[^0-9]/g, "")}`} className="text-[11px] font-bold text-[#0f4c5c] hover:underline">
                  Call Customer
                </a>
                <a
                  href={`https://wa.me/91${String(r.mobile || "").replace(/[^0-9]/g, "")}?text=${encodeURIComponent(`Hi ${r.fullName || ""}, regarding your URAAN tour request ${r.requestId}:`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] font-bold text-emerald-700 hover:underline"
                >
                  WhatsApp
                </a>
                {r.customPlan && (
                  <span className="ml-auto text-[11px] font-extrabold text-[#e36414]">
                    Quoted: {formatINR(calcPlanPricing(r.customPlan.baseCost, r.customPlan.discountType, r.customPlan.discountValue, r.customPlan.gstRate).grandTotal)}
                  </span>
                )}
              </div>
            </div>
          ))}
          {filteredRequests.length === 0 && (
            <div className="bg-white rounded-2xl border border-[#e8e2d9] p-8 text-center text-xs text-[#0f4c5c]/65">
              No custom tour requests found for this filter.
            </div>
          )}
        </div>
      )}

      {/* TAB 5: HERO BANNER SLIDER */}
      {tab === "hero" && (
        <AdminHeroTab
          heroSlides={heroSlides}
          setHeroSlides={setHeroSlides}
          heroSettings={heroSettings}
          setHeroSettings={setHeroSettings}
          aboutProfile={aboutProfile}
          onSyncDoc={onSyncDoc}
          showToast={showToast}
        />
      )}

      {/* TAB 6: ABOUT, NOTES, BRAND LOGO & ACCOUNT SECURITY */}
      {tab === "about" && (
        <AdminAboutNotesTab
          aboutProfile={aboutProfile}
          setAboutProfile={setAboutProfile}
          notes={notes}
          setNotes={setNotes}
          admins={admins}
          setAdmins={setAdmins}
          currentAdmin={currentAdmin}
          onPreviewAbout={onPreviewAbout}
          onSyncDoc={onSyncDoc}
          showToast={showToast}
        />
      )}

      {/* TAB 6: DATABASE (FIREBASE REST SYNC) */}
      {tab === "database" && (
        <AdminDatabaseTab
          fbConfig={fbConfig}
          setFbConfig={setFbConfig}
          syncLogs={syncLogs}
          onPushAll={onPushAll}
          onPullAll={onPullAll}
          onExportBackup={onExportBackup}
          onImportBackup={onImportBackup}
          showToast={showToast}
        />
      )}

      {builderReq && (
        <AdminPlanBuilderModal
          req={builderReq}
          aboutProfile={aboutProfile}
          onClose={() => setBuilderReq(null)}
          onSave={(updatedReq) => {
            setCustomRequests((prev) => {
              const exists = prev.some((x) => x.id === updatedReq.id);
              return exists ? prev.map((x) => (x.id === updatedReq.id ? updatedReq : x)) : [updatedReq, ...prev];
            });
            onSyncDoc("customRequests", updatedReq.id, updatedReq);
            setBuilderReq(null);
            showToast(`Custom plan ${updatedReq.requestId} saved!`, "success");
          }}
        />
      )}
    </div>
  );
}

// ============================================================================
// MAIN APPLICATION (DEFAULT EXPORT)
// ============================================================================
export default function UraanTravels() {
  const [packages, setPackages] = useState(() => loadJson(KEYS.PACKAGES, INITIAL_PACKAGES));
  const [bookings, setBookings] = useState(() => loadJson(KEYS.BOOKINGS, INITIAL_BOOKINGS));
  const [customers, setCustomers] = useState(() => loadJson(KEYS.CUSTOMERS, INITIAL_CUSTOMERS));
  const [retailers, setRetailers] = useState(() => loadJson(KEYS.RETAILERS, INITIAL_RETAILERS));
  const [customRequests, setCustomRequests] = useState(() => loadJson(KEYS.CUSTOM_REQUESTS, INITIAL_CUSTOM_REQUESTS));
  const [admins, setAdmins] = useState(() => {
    const loaded = loadJson(KEYS.ADMINS, []);
    return Array.isArray(loaded) && loaded.length > 0 ? loaded : INITIAL_ADMINS;
  });
  const [aboutProfile, setAboutProfile] = useState(() => ({
    ...DEFAULT_ABOUT_PROFILE,
    ...loadJson(KEYS.ABOUT_PROFILE, {})
  }));
  const [notes, setNotes] = useState(() => loadJson(KEYS.NOTES, INITIAL_NOTES));
  const [heroSlides, setHeroSlides] = useState(() => {
    const loaded = loadJson(KEYS.HERO_SLIDES, null);
    return Array.isArray(loaded) ? loaded : INITIAL_HERO_SLIDES;
  });
  const [heroSettings, setHeroSettings] = useState(() => ({
    ...DEFAULT_HERO_SETTINGS,
    ...loadJson(KEYS.HERO_SETTINGS, {})
  }));
  const [fbConfig, setFbConfig] = useState(() => ({
    ...DEFAULT_FB_CONFIG,
    ...loadJson(KEYS.FIREBASE_CONFIG, {})
  }));

  const [customerSession, setCustomerSession] = useState(() => loadString(KEYS.CUSTOMER_SESSION, ""));
  const [retailerSession, setRetailerSession] = useState(() => loadString(KEYS.RETAILER_SESSION, ""));
  const [adminSession, setAdminSession] = useState(() => loadString(KEYS.ADMIN_SESSION, ""));

  const [activePortal, setActivePortal] = useState("customer");
  const [customerPage, setCustomerPage] = useState("home");
  const [activeCategory, setActiveCategory] = useState("All");
  const [searchTerm, setSearchTerm] = useState("");

  const [showCustomerAuth, setShowCustomerAuth] = useState(false);
  const [showMyBookings, setShowMyBookings] = useState(false);
  const [myBookingsTab, setMyBookingsTab] = useState("bookings");
  const [selectedPackage, setSelectedPackage] = useState(null);
  const [showCustomTourModal, setShowCustomTourModal] = useState(false);
  const [viewProposalReq, setViewProposalReq] = useState(null);
  const [acceptPlanReq, setAcceptPlanReq] = useState(null);
  const [activeNoteModal, setActiveNoteModal] = useState(null);

  const [syncLogs, setSyncLogs] = useState([]);
  const [toasts, setToasts] = useState([]);
  const toastSeq = useRef(0);

  const showToast = (msg, type = "success") => {
    const id = ++toastSeq.current;
    setToasts((prev) => [...prev, { id, msg, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3800);
  };

  const addSyncLog = (message, ok = true) => {
    const ts = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    setSyncLogs((prev) => [{ ts, message, ok }, ...prev].slice(0, 12));
  };

  // Persist to localStorage
  useEffect(() => { saveJson(KEYS.PACKAGES, packages); }, [packages]);
  useEffect(() => { saveJson(KEYS.BOOKINGS, bookings); }, [bookings]);
  useEffect(() => { saveJson(KEYS.CUSTOMERS, customers); }, [customers]);
  useEffect(() => { saveJson(KEYS.RETAILERS, retailers); }, [retailers]);
  useEffect(() => { saveJson(KEYS.CUSTOM_REQUESTS, customRequests); }, [customRequests]);
  useEffect(() => { saveJson(KEYS.ADMINS, admins); }, [admins]);
  useEffect(() => { saveJson(KEYS.ABOUT_PROFILE, aboutProfile); }, [aboutProfile]);
  useEffect(() => { saveJson(KEYS.NOTES, notes); }, [notes]);
  useEffect(() => { saveJson(KEYS.HERO_SLIDES, heroSlides); }, [heroSlides]);
  useEffect(() => { saveJson(KEYS.HERO_SETTINGS, heroSettings); }, [heroSettings]);
  useEffect(() => { saveJson(KEYS.FIREBASE_CONFIG, fbConfig); }, [fbConfig]);
  useEffect(() => { saveString(KEYS.CUSTOMER_SESSION, customerSession); }, [customerSession]);
  useEffect(() => { saveString(KEYS.RETAILER_SESSION, retailerSession); }, [retailerSession]);
  useEffect(() => { saveString(KEYS.ADMIN_SESSION, adminSession); }, [adminSession]);

  // Dynamic Favicon
  useEffect(() => {
    try {
      let link = document.querySelector("link[rel~='icon']");
      if (!link) {
        link = document.createElement("link");
        link.rel = "icon";
        document.head.appendChild(link);
      }
      if (aboutProfile && aboutProfile.logoUrl) {
        link.href = aboutProfile.logoUrl;
      } else {
        link.href =
          "data:image/svg+xml;utf8," +
          encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
              '<rect width="64" height="64" rx="14" fill="#0f4c5c"/>' +
              '<path d="M52 12L28 36M52 12L36 52L28 36L12 28L52 12Z" fill="none" stroke="#fb8b24" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>' +
            '</svg>'
          );
      }
    } catch (e) {
      // Ignore favicon errors
    }
  }, [aboutProfile && aboutProfile.logoUrl]);

  // Optional Firestore REST single-doc auto-sync
  const syncDocAsync = async (collection, docId, data) => {
    if (!fbConfig.connected || !fbConfig.autoSync) return;
    const res = await fsWriteDoc(fbConfig, collection, docId, data);
    if (res.ok) {
      addSyncLog(`Synced ${collection}/${docId}`, true);
    } else {
      addSyncLog(`Sync failed ${collection}/${docId} (${res.error})`, false);
    }
  };

  const pushAllToCloud = async (cfgOverride) => {
    const cfg = cfgOverride || fbConfig;
    if (!cfg.projectId || !cfg.apiKey) {
      showToast("Please enter Firebase projectId and apiKey first.", "error");
      return;
    }
    let count = 0;
    const writeGroup = async (col, list) => {
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (!item || !item.id) continue;
        const r = await fsWriteDoc(cfg, col, item.id, item);
        if (!r.ok) return r;
        count += 1;
      }
      return { ok: true };
    };
    const groups = [
      ["packages", packages],
      ["bookings", bookings],
      ["customers", customers],
      ["retailers", retailers],
      ["customRequests", customRequests],
      ["notes", notes],
      ["admins", admins],
      ["heroSlides", heroSlides]
    ];
    for (let g = 0; g < groups.length; g++) {
      const [colName, list] = groups[g];
      const res = await writeGroup(colName, list);
      if (!res.ok) {
        addSyncLog(`Push failed on ${colName} (${res.error})`, false);
        showToast(`Push failed on ${colName}: ${res.error}`, "error");
        return;
      }
    }
    const rAbout = await fsWriteDoc(cfg, "aboutProfile", "main", { ...aboutProfile, id: "main" });
    if (!rAbout.ok) {
      addSyncLog(`Push failed on aboutProfile (${rAbout.error})`, false);
      showToast(`Push failed: ${rAbout.error}`, "error");
      return;
    }
    count += 1;
    const rHeroSet = await fsWriteDoc(cfg, "heroSettings", "default", { ...heroSettings, id: "default" });
    if (!rHeroSet.ok) {
      addSyncLog(`Push failed on heroSettings (${rHeroSet.error})`, false);
      showToast(`Push failed: ${rHeroSet.error}`, "error");
      return;
    }
    count += 1;

    setFbConfig((prev) => ({ ...prev, lastSyncAt: new Date().toLocaleTimeString("en-IN") }));
    addSyncLog(`Pushed ${count} records to Cloud Firestore`, true);
    showToast(`Pushed ${count} records to Cloud Firestore!`, "success");
  };

  const pullAllFromCloud = async (cfgOverride, silent = false) => {
    const cfg = cfgOverride || fbConfig;
    if (!cfg.projectId || !cfg.apiKey) {
      if (!silent) showToast("Please configure Firebase credentials first.", "error");
      return;
    }
    const [pRes, bRes, cRes, rRes, crRes, nRes, admRes, hsRes, hSetRes, aRes] = await Promise.all([
      fsListCollection(cfg, "packages"),
      fsListCollection(cfg, "bookings"),
      fsListCollection(cfg, "customers"),
      fsListCollection(cfg, "retailers"),
      fsListCollection(cfg, "customRequests"),
      fsListCollection(cfg, "notes"),
      fsListCollection(cfg, "admins"),
      fsListCollection(cfg, "heroSlides"),
      fsListCollection(cfg, "heroSettings"),
      fsListCollection(cfg, "aboutProfile")
    ]);
    if (!pRes.ok) {
      addSyncLog(`Pull failed (${pRes.error})`, false);
      if (!silent) showToast(`Pull failed: ${pRes.error}`, "error");
      return;
    }
    if (pRes.items.length > 0) setPackages(pRes.items);
    if (bRes.ok && bRes.items.length > 0) setBookings(bRes.items);
    if (cRes.ok && cRes.items.length > 0) setCustomers(cRes.items);
    if (rRes.ok && rRes.items.length > 0) setRetailers(rRes.items);
    if (crRes.ok && crRes.items.length > 0) setCustomRequests(crRes.items);
    if (nRes.ok && nRes.items.length > 0) setNotes(nRes.items);
    if (admRes.ok && admRes.items.length > 0) setAdmins(admRes.items);
    if (hsRes.ok && hsRes.items.length > 0) setHeroSlides(hsRes.items);
    if (hSetRes.ok && hSetRes.items.length > 0) {
      const defSet = hSetRes.items.find((d) => d.id === "default") || hSetRes.items[0];
      if (defSet) setHeroSettings((prev) => ({ ...prev, ...defSet }));
    }
    if (aRes.ok && aRes.items.length > 0) {
      const mainDoc = aRes.items.find((d) => d.id === "main") || aRes.items[0];
      if (mainDoc) setAboutProfile((prev) => ({ ...prev, ...mainDoc }));
    }
    setFbConfig((prev) => ({ ...prev, lastSyncAt: new Date().toLocaleTimeString("en-IN") }));
    addSyncLog("Pulled latest data from Cloud Firestore", true);
    if (!silent) showToast("Cloud data synced locally (empty collections preserved).", "success");
  };

  useEffect(() => {
    if (!fbConfig.connected || !fbConfig.pollSeconds || fbConfig.pollSeconds <= 0) return undefined;
    const timer = window.setInterval(() => {
      pullAllFromCloud(null, true);
    }, fbConfig.pollSeconds * 1000);
    return () => window.clearInterval(timer);
  }, [fbConfig.connected, fbConfig.pollSeconds]);

  const activePackages = useMemo(() => (packages || []).filter((p) => p && p.active), [packages]);
  const filteredPackages = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return activePackages.filter((p) => {
      const matchCat = activeCategory === "All" || p.category === activeCategory;
      const matchSearch =
        !q ||
        String(p.title || "").toLowerCase().includes(q) ||
        String(p.destination || "").toLowerCase().includes(q) ||
        String(p.category || "").toLowerCase().includes(q);
      return matchCat && matchSearch;
    });
  }, [activePackages, activeCategory, searchTerm]);

  const myBookingsList = useMemo(
    () => (customerSession ? bookings.filter((b) => b.customerMobile === customerSession) : []),
    [bookings, customerSession]
  );
  const myRequestsList = useMemo(
    () => (customerSession ? customRequests.filter((r) => r.mobile === customerSession) : []),
    [customRequests, customerSession]
  );
  const publishedNotes = useMemo(() => {
    return [...(notes || [])]
      .filter((n) => n && n.published)
      .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
  }, [notes]);

  const handleSaveBooking = (newBooking) => {
    setBookings((prev) => [newBooking, ...prev]);
    syncDocAsync("bookings", newBooking.id, newBooking);
    showToast(`Booking ${newBooking.bookingCode} confirmed!`, "success");
  };

  const handleCancelBooking = (bookingId) => {
    setBookings((prev) => prev.map((b) => (b.id === bookingId ? { ...b, status: "Cancelled" } : b)));
    const found = bookings.find((b) => b.id === bookingId);
    if (found) syncDocAsync("bookings", bookingId, { ...found, status: "Cancelled" });
    showToast("Booking cancelled.", "info");
  };

  const handleOpenPackage = (pkg) => {
    if (!customerSession) {
      setShowCustomerAuth(true);
      showToast("Please login with your 10-digit mobile number to book.", "info");
      return;
    }
    setSelectedPackage(pkg);
  };

  const handleOpenMyBookings = () => {
    if (!customerSession) {
      setShowCustomerAuth(true);
      showToast("Login to view your bookings & custom plans.", "info");
      return;
    }
    setShowMyBookings(true);
  };

  const handleCreateCustomRequest = (reqObj) => {
    setCustomRequests((prev) => [reqObj, ...prev]);
    syncDocAsync("customRequests", reqObj.id, reqObj);
    showToast(`Custom tour request ${reqObj.requestId} sent!`, "success");
  };

  const handleRequestRevision = (reqId, noteText) => {
    setCustomRequests((prev) =>
      prev.map((r) => (r.id === reqId ? { ...r, status: "Revision Requested", revisionNote: noteText } : r))
    );
    const found = customRequests.find((r) => r.id === reqId);
    if (found) syncDocAsync("customRequests", reqId, { ...found, status: "Revision Requested", revisionNote: noteText });
    setViewProposalReq(null);
    showToast("Revision request sent to URAAN team!", "success");
  };

  const handleAcceptCustomPlanPayment = (reqObj, paymentMethod) => {
    const plan = reqObj.customPlan;
    const pr = calcPlanPricing(plan.baseCost, plan.discountType, plan.discountValue, plan.gstRate);
    const dn = calcDaysNights(plan.startDate || reqObj.startDate, plan.endDate || reqObj.endDate);
    const code = generateBookingCode();
    const newBooking = {
      id: "bkg-" + Date.now(),
      bookingCode: code,
      invoiceNumber: generateInvoiceNo(code),
      packageId: reqObj.requestId,
      packageTitle: plan.planTitle || reqObj.destinations,
      duration: dn ? dn.label : reqObj.durationLabel || "Custom",
      customerName: reqObj.fullName,
      customerMobile: reqObj.mobile,
      travelDate: plan.startDate || reqObj.startDate,
      guests: (Number(plan.adults) || 2) + (Number(plan.children) || 0),
      baseMrpTotal: pr.baseCost,
      discountPercent: pr.discountType === "percent" ? pr.discountValue : 0,
      discountAmount: pr.discountAmount,
      taxableAmount: pr.taxableValue,
      cgstAmount: pr.cgstAmount,
      sgstAmount: pr.sgstAmount,
      gstAmount: pr.gstAmount,
      totalAmount: pr.grandTotal,
      paymentMethod,
      paymentStatus: paymentMethod === "Pay at Office" ? "Pending" : "Paid",
      status: "Confirmed",
      source: "Custom Plan",
      createdAt: getTodayDate()
    };
    setBookings((prev) => [newBooking, ...prev]);
    syncDocAsync("bookings", newBooking.id, newBooking);
    setCustomRequests((prev) => prev.map((r) => (r.id === reqObj.id ? { ...r, status: "Confirmed" } : r)));
    syncDocAsync("customRequests", reqObj.id, { ...reqObj, status: "Confirmed" });
    setAcceptPlanReq(null);
    setViewProposalReq(null);
    showToast(`Custom Plan booked! Ticket: ${code}`, "success");
    return newBooking;
  };

  return (
    <div className="min-h-screen bg-[#faf7f2] text-[#0f4c5c] font-sans flex flex-col">
      {/* TOAST STACK */}
      <div className="fixed top-20 right-4 z-[90] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto px-4 py-3 rounded-xl shadow-xl text-xs sm:text-sm font-semibold text-white border-l-4 ${
              t.type === "error"
                ? "bg-red-700 border-red-300"
                : t.type === "info"
                ? "bg-[#0f4c5c] border-[#fb8b24]"
                : "bg-[#0f4c5c] border-emerald-400"
            }`}
          >
            {t.msg}
          </div>
        ))}
      </div>

      {/* STICKY NAVBAR */}
      <nav className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-[#e8e2d9] shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 md:h-20 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => { setActivePortal("customer"); setCustomerPage("home"); }} className="flex items-center">
              <BrandLogo profile={aboutProfile} size="md" dark={false} showTagline={false} />
            </button>
            <span
              title={fbConfig.connected ? "Connected to Cloud Firestore" : "Running on browser localStorage"}
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border border-[#e8e2d9] bg-[#faf7f2]"
            >
              <span className={`w-2 h-2 rounded-full ${fbConfig.connected ? "bg-emerald-500 animate-pulse" : "bg-slate-400"}`} />
              {fbConfig.connected ? "Cloud Live" : "Local Mode"}
            </span>
          </div>

          <div className="hidden lg:flex items-center gap-5 text-sm font-semibold text-[#0f4c5c]/80">
            <button type="button" onClick={() => { setActivePortal("customer"); setCustomerPage("home"); }} className={`hover:text-[#e36414] ${activePortal === "customer" && customerPage === "home" ? "text-[#e36414]" : ""}`}>Packages</button>
            <button type="button" onClick={() => { setActivePortal("customer"); setShowCustomTourModal(true); }} className="hover:text-[#e36414]">Custom Tour Plan</button>
            <button type="button" onClick={() => { setActivePortal("customer"); setCustomerPage("about"); }} className={`hover:text-[#e36414] ${activePortal === "customer" && customerPage === "about" ? "text-[#e36414]" : ""}`}>About Us</button>
            <button type="button" onClick={handleOpenMyBookings} className="inline-flex items-center gap-1.5 hover:text-[#e36414]">
              My Bookings
              {customerSession && myBookingsList.length + myRequestsList.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#e36414] text-white text-[10px] font-bold">
                  {myBookingsList.length + myRequestsList.length}
                </span>
              )}
            </button>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap justify-end">
            <button type="button" onClick={() => setActivePortal("retailer")} className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-bold border ${activePortal === "retailer" ? "bg-[#e36414] text-white border-[#e36414]" : "bg-white text-[#0f4c5c] border-[#e8e2d9]"}`}>Retailer B2B</button>
            <button type="button" onClick={() => setActivePortal("admin")} className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-bold border ${activePortal === "admin" ? "bg-[#0f4c5c] text-white border-[#0f4c5c]" : "bg-[#0f4c5c]/5 text-[#0f4c5c] border-[#0f4c5c]/20"}`}>Admin Portal</button>
            {customerSession ? (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#fff3e8] border border-[#e36414]/30 text-xs font-bold text-[#0f4c5c]">
                <span className="hidden sm:inline">+91 {customerSession}</span>
                <button type="button" onClick={() => { setCustomerSession(""); showToast("Logged out.", "info"); }} className="text-[#e36414] hover:underline font-extrabold">Logout</button>
              </div>
            ) : (
              <button type="button" onClick={() => setShowCustomerAuth(true)} className="px-3 py-1.5 rounded-xl bg-[#e36414] hover:bg-[#c8550e] text-white text-xs font-bold">Login</button>
            )}
          </div>
        </div>
      </nav>

      {/* ==================== CUSTOMER HOME ==================== */}
      {activePortal === "customer" && customerPage === "home" && (
        <main className="flex-1">
          <HeroCarousel
            slides={heroSlides}
            settings={heroSettings}
            tagline={aboutProfile.tagline}
            searchTerm={searchTerm}
            setSearchTerm={setSearchTerm}
            onPlanCustomTour={() => setShowCustomTourModal(true)}
            previewMode={false}
          />

          {/* CATEGORY PILLS & CURATED TOUR PACKAGES GRID */}
          <section id="packages" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <span className="text-xs font-bold uppercase tracking-widest text-[#e36414]">Handpicked Escapes</span>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0f4c5c] mt-1">Popular Tour Packages</h2>
              </div>
              <div className="flex flex-wrap gap-2">
                {["All", "Hills", "Beach", "Heritage", "Spiritual"].map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setActiveCategory(cat)}
                    className={`px-4 py-2 rounded-full text-xs font-bold border transition-colors ${
                      activeCategory === cat
                        ? "bg-[#0f4c5c] text-white border-[#0f4c5c]"
                        : "bg-white text-[#0f4c5c] border-[#e8e2d9] hover:border-[#e36414]"
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {filteredPackages.length === 0 ? (
              <div className="bg-white rounded-3xl border border-[#e8e2d9] p-10 text-center space-y-2">
                <p className="text-base font-extrabold text-[#0f4c5c]">No packages match your search.</p>
                <p className="text-xs text-[#0f4c5c]/70">Try clearing the filter or request a custom tour plan below.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredPackages.map((pkg) => {
                  const pr = calcPackagePricing(pkg.mrp, pkg.discountPercent, 1);
                  const savings = Math.max(0, pr.unitMrp - pr.unitFinal);
                  return (
                    <article
                      key={pkg.id}
                      className="bg-white rounded-3xl border border-[#e8e2d9] overflow-hidden shadow-sm hover:shadow-xl transition-shadow flex flex-col"
                    >
                      <div className="relative h-52 bg-slate-200 overflow-hidden">
                        {pkg.image && (
                          <img
                            src={pkg.image}
                            alt={pkg.title}
                            onError={(e) => { e.currentTarget.style.display = "none"; }}
                            className="w-full h-full object-cover"
                          />
                        )}
                        {pr.discPct > 0 && (
                          <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-[#e36414] text-white text-[11px] font-extrabold shadow">
                            {pr.discPct}% OFF
                          </span>
                        )}
                        <span className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-white/95 text-[#0f4c5c] text-[11px] font-bold shadow">
                          {pkg.duration}
                        </span>
                      </div>
                      <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                        <div className="space-y-2">
                          <div className="flex items-center justify-between text-[11px] font-bold text-[#e36414] uppercase tracking-wider">
                            <span>{pkg.category}</span>
                            <span className="text-[#0f4c5c]/70">★ {pkg.rating || 4.8}</span>
                          </div>
                          <h3 className="text-lg font-extrabold text-[#0f4c5c] leading-snug">{pkg.title}</h3>
                          <p className="text-xs text-[#0f4c5c]/70">{pkg.destination}</p>
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {(pkg.inclusions || []).slice(0, 3).map((inc, idx) => (
                              <span key={idx} className="px-2 py-0.5 rounded-lg bg-[#faf7f2] border border-[#e8e2d9] text-[10px] font-semibold text-[#0f4c5c]/80">
                                {inc}
                              </span>
                            ))}
                          </div>
                        </div>
                        <div className="pt-3 border-t border-[#e8e2d9] flex items-end justify-between gap-3">
                          <div>
                            {pr.discPct > 0 && (
                              <div className="flex items-center gap-1.5 text-[11px]">
                                <span className="line-through text-slate-400">{formatINR(pr.unitMrp)}</span>
                                <span className="text-emerald-700 font-bold">Save {formatINR(savings)}</span>
                              </div>
                            )}
                            <div className="text-xl font-extrabold text-[#0f4c5c]">
                              {formatINR(pr.unitFinal)} <span className="text-[11px] font-semibold text-[#0f4c5c]/60">/ person</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleOpenPackage(pkg)}
                            className="px-4 py-2.5 rounded-xl bg-[#0f4c5c] hover:bg-[#e36414] text-white text-xs font-bold transition-colors whitespace-nowrap"
                          >
                            Book Now
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* PLAN YOUR OWN TOUR CTA BANNER */}
          <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-12">
            <div className="bg-gradient-to-r from-[#0f4c5c] to-[#156074] rounded-3xl p-6 sm:p-10 text-white flex flex-col md:flex-row items-center justify-between gap-6 shadow-lg">
              <div className="space-y-2 text-center md:text-left max-w-2xl">
                <span className="inline-block px-3 py-1 rounded-full bg-white/15 text-[#fb8b24] text-[11px] font-bold uppercase tracking-widest">
                  Tailor-Made Holidays
                </span>
                <h2 className="text-2xl sm:text-3xl font-extrabold">Want a Trip Planned Your Way?</h2>
                <p className="text-xs sm:text-sm text-white/80">
                  Tell us your dates, pickup city, and dream destinations. Our team will send you a custom day-by-day itinerary and quotation—no advance payment required.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCustomTourModal(true)}
                className="px-6 py-3.5 rounded-xl bg-[#e36414] hover:bg-[#c8550e] text-white text-sm font-bold shadow-lg whitespace-nowrap"
              >
                Plan Your Own Tour →
              </button>
            </div>
          </section>

          {/* BOTTOM SECTION: LARGE FOUNDER PHOTO + COMPACT NOTES DIRECTLY UNDERNEATH */}
          <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-14">
            <div className="bg-gradient-to-b from-white to-[#f5efe6] rounded-3xl border border-[#e8e2d9] p-6 sm:p-10 shadow-sm space-y-8">
              <div className="text-center space-y-2">
                <span className="inline-block px-3 py-1 rounded-full bg-[#fff3e8] text-[#e36414] text-[11px] font-bold uppercase tracking-widest">
                  Meet Our Founder &amp; Travel Notes
                </span>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0f4c5c]">
                  Guided by Passion, Backed by Trust
                </h2>
              </div>

              {/* TOP / CENTER: LARGE FOUNDER PHOTO */}
              <FounderPortrait profile={aboutProfile} size="large" />

              {/* DIRECTLY UNDERNEATH: COMPACT / SMALLER NOTES GRID */}
              <div className="pt-6 border-t border-[#e8e2d9] space-y-4">
                <div className="text-center">
                  <h3 className="text-sm font-extrabold uppercase tracking-widest text-[#0f4c5c]/80">
                    Founder&apos;s Notes &amp; Travel Guides
                  </h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-w-4xl mx-auto">
                  {publishedNotes.slice(0, 6).map((n) => (
                    <article
                      key={n.id}
                      onClick={() => setActiveNoteModal(n)}
                      className="cursor-pointer bg-white rounded-2xl border border-[#e8e2d9] p-3.5 shadow-sm hover:shadow-md hover:border-[#e36414]/40 transition-all flex gap-3 items-start"
                    >
                      {n.coverImage ? (
                        <img
                          src={n.coverImage}
                          alt={n.title}
                          onError={(e) => { e.currentTarget.style.display = "none"; }}
                          className="w-12 h-12 rounded-xl object-cover shrink-0 bg-slate-100"
                        />
                      ) : (
                        <div className="w-12 h-12 rounded-xl bg-[#fff3e8] text-[#e36414] flex items-center justify-center shrink-0 text-xs font-extrabold">
                          NOTE
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {n.pinned && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-bold uppercase">
                              Pinned
                            </span>
                          )}
                          <span className="text-[10px] font-bold uppercase text-[#e36414]">
                            {n.category}
                          </span>
                        </div>
                        <h4 className="text-xs font-extrabold text-[#0f4c5c] leading-snug line-clamp-1">
                          {n.title}
                        </h4>
                        <p className="text-[11px] text-[#0f4c5c]/70 leading-snug line-clamp-2">
                          {n.summary}
                        </p>
                        <div className="flex items-center justify-between pt-0.5 text-[10px] text-[#0f4c5c]/55">
                          <span>{n.createdAt}</span>
                          <span className="font-bold text-[#e36414]">Read →</span>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
                <div className="text-center pt-2">
                  <button
                    type="button"
                    onClick={() => setCustomerPage("about")}
                    className="px-5 py-2.5 rounded-xl border border-[#0f4c5c] text-[#0f4c5c] hover:bg-[#0f4c5c] hover:text-white text-xs font-bold transition-colors"
                  >
                    View About Us &amp; All Notes →
                  </button>
                </div>
              </div>
            </div>
          </section>
        </main>
      )}

      {activePortal === "customer" && customerPage === "about" && (
        <AboutUsPage profile={aboutProfile} notes={publishedNotes} onBack={() => setCustomerPage("home")} onOpenNote={(n) => setActiveNoteModal(n)} onOpenCustomTour={() => setShowCustomTourModal(true)} />
      )}

      {activePortal === "retailer" && (
        <main className="flex-1">
          <RetailerPortalView aboutProfile={aboutProfile} retailers={retailers} setRetailers={setRetailers} retailerSession={retailerSession} setRetailerSession={setRetailerSession} packages={activePackages} bookings={bookings} onConfirmBooking={handleSaveBooking} onSyncDoc={syncDocAsync} showToast={showToast} />
        </main>
      )}

      {activePortal === "admin" && (
        <main className="flex-1">
          <AdminPortalView
            adminSession={adminSession}
            setAdminSession={setAdminSession}
            admins={admins}
            setAdmins={setAdmins}
            packages={packages}
            setPackages={setPackages}
            bookings={bookings}
            setBookings={setBookings}
            retailers={retailers}
            setRetailers={setRetailers}
            customRequests={customRequests}
            setCustomRequests={setCustomRequests}
            aboutProfile={aboutProfile}
            setAboutProfile={setAboutProfile}
            notes={notes}
            setNotes={setNotes}
            heroSlides={heroSlides}
            setHeroSlides={setHeroSlides}
            heroSettings={heroSettings}
            setHeroSettings={setHeroSettings}
            fbConfig={fbConfig}
            setFbConfig={setFbConfig}
            syncLogs={syncLogs}
            onPushAll={pushAllToCloud}
            onPullAll={pullAllFromCloud}
            onSyncDoc={syncDocAsync}
            onPreviewAbout={() => { setActivePortal("customer"); setCustomerPage("about"); }}
            onExportBackup={() => {
              const payload = { packages, bookings, customers, retailers, customRequests, admins, aboutProfile, notes, heroSlides, heroSettings, exportedAt: new Date().toISOString() };
              const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
              const a = document.createElement("a");
              a.href = URL.createObjectURL(blob);
              a.download = `uraan-backup-${getTodayDate()}.json`;
              a.click();
              showToast("JSON backup downloaded (includes hero slides & admins)!", "success");
            }}
            onImportBackup={(parsed) => {
              if (Array.isArray(parsed.packages)) setPackages(parsed.packages);
              if (Array.isArray(parsed.bookings)) setBookings(parsed.bookings);
              if (Array.isArray(parsed.customers)) setCustomers(parsed.customers);
              if (Array.isArray(parsed.retailers)) setRetailers(parsed.retailers);
              if (Array.isArray(parsed.customRequests)) setCustomRequests(parsed.customRequests);
              if (Array.isArray(parsed.admins) && parsed.admins.length > 0) setAdmins(parsed.admins);
              if (parsed.aboutProfile && typeof parsed.aboutProfile === "object") setAboutProfile({ ...DEFAULT_ABOUT_PROFILE, ...parsed.aboutProfile });
              if (Array.isArray(parsed.notes)) setNotes(parsed.notes);
              if (Array.isArray(parsed.heroSlides)) setHeroSlides(parsed.heroSlides);
              if (parsed.heroSettings && typeof parsed.heroSettings === "object") setHeroSettings({ ...DEFAULT_HERO_SETTINGS, ...parsed.heroSettings });
              showToast("Backup restored successfully!", "success");
            }}
            showToast={showToast}
          />
        </main>
      )}

      {activePortal === "customer" && (
        <footer className="bg-[#0f4c5c] text-white/85 py-10 mt-auto">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row items-center justify-between gap-6 text-xs">
            <div className="flex flex-col sm:flex-row items-center gap-4 text-center sm:text-left">
              <BrandLogo profile={aboutProfile} size="sm" dark={true} showTagline={false} />
              <div className="text-white/75 space-y-0.5 sm:border-l sm:border-white/20 sm:pl-4">
                <div>{aboutProfile.address}</div>
                <div>{aboutProfile.phone} • {aboutProfile.email}{aboutProfile.gstin ? ` • GSTIN: ${aboutProfile.gstin}` : ""}</div>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-4 font-semibold">
              <button type="button" onClick={() => setCustomerPage("about")} className="hover:text-[#fb8b24]">About Us</button>
              <button type="button" onClick={() => setShowCustomTourModal(true)} className="hover:text-[#fb8b24]">Custom Tour Plan</button>
              {aboutProfile.whatsapp && (
                <a href={`https://wa.me/${String(aboutProfile.whatsapp).replace(/[^0-9]/g, "")}`} target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-500">WhatsApp</a>
              )}
            </div>
          </div>
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-6 pt-5 border-t border-white/10 text-center text-[11px] text-white/50">
            © 2026 {aboutProfile.agencyName}. All rights reserved.
          </div>
        </footer>
      )}

      {showCustomerAuth && (
        <CustomerAuthModal aboutProfile={aboutProfile} customers={customers} setCustomers={setCustomers} onClose={() => setShowCustomerAuth(false)} onSuccess={(mobile) => { setCustomerSession(mobile); setShowCustomerAuth(false); showToast(`Logged in as +91 ${mobile}`, "success"); }} onSyncDoc={syncDocAsync} showToast={showToast} />
      )}
      {selectedPackage && (
        <PackageBookingModal pkg={selectedPackage} aboutProfile={aboutProfile} customerMobile={customerSession} onClose={() => setSelectedPackage(null)} onConfirmBooking={handleSaveBooking} />
      )}
      {showCustomTourModal && (
        <CustomTourRequestModal defaultMobile={customerSession} onClose={() => setShowCustomTourModal(false)} onSubmit={handleCreateCustomRequest} />
      )}
      {showMyBookings && (
        <MyBookingsDrawer tab={myBookingsTab} setTab={setMyBookingsTab} bookings={myBookingsList} requests={myRequestsList} aboutProfile={aboutProfile} onClose={() => setShowMyBookings(false)} onCancelBooking={handleCancelBooking} onViewProposal={(r) => setViewProposalReq(r)} />
      )}
      {viewProposalReq && (
        <CustomerProposalModal req={viewProposalReq} aboutProfile={aboutProfile} onClose={() => setViewProposalReq(null)} onRequestRevision={handleRequestRevision} onAcceptPlan={() => setAcceptPlanReq(viewProposalReq)} />
      )}
      {acceptPlanReq && (
        <AcceptPlanPaymentModal req={acceptPlanReq} aboutProfile={aboutProfile} onClose={() => setAcceptPlanReq(null)} onConfirm={handleAcceptCustomPlanPayment} />
      )}
      {activeNoteModal && (
        <NoteReaderModal note={activeNoteModal} onClose={() => setActiveNoteModal(null)} />
      )}
    </div>
  );
}

// ============================================================================
// CUSTOMER, RETAILER & ABOUT HELPER COMPONENTS
// ============================================================================
function CustomerAuthModal({ aboutProfile, customers, setCustomers, onClose, onSuccess, onSyncDoc, showToast }) {
  const [mode, setMode] = useState("login");
  const [mobile, setMobile] = useState("");
  const [password, setPassword] = useState("");

  const handleSubmit = (e) => {
    e.preventDefault();
    const cleanMob = mobile.replace(/[^0-9]/g, "");
    if (cleanMob.length !== 10) { showToast("Please enter a valid 10-digit mobile number.", "error"); return; }
    if (password.length < 4) { showToast("Password must be at least 4 characters.", "error"); return; }
    if (mode === "login") {
      const found = customers.find((c) => c.mobile === cleanMob && c.password === password);
      if (!found) { showToast("Invalid mobile number or password.", "error"); return; }
      onSuccess(cleanMob);
    } else {
      if (customers.some((c) => c.mobile === cleanMob)) { showToast("Mobile already registered. Please login.", "info"); setMode("login"); return; }
      const newCust = { id: "cust-" + Date.now(), mobile: cleanMob, password, name: "URAAN Traveller", createdAt: getTodayDate() };
      setCustomers((prev) => [newCust, ...prev]);
      onSyncDoc("customers", newCust.id, newCust);
      onSuccess(cleanMob);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0f4c5c]/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 shadow-2xl relative">
        <button type="button" onClick={onClose} className="absolute top-4 right-4 w-8 h-8 rounded-full bg-[#faf7f2] hover:bg-[#e36414] hover:text-white flex items-center justify-center"><IconClose className="w-4 h-4" /></button>
        <div className="mb-4"><BrandLogo profile={aboutProfile} size="sm" dark={false} showTagline={false} /></div>
        <h2 className="text-2xl font-extrabold text-[#0f4c5c]">{mode === "login" ? "Customer Login" : "Create Account"}</h2>
        <div className="grid grid-cols-2 gap-2 mt-4 p-1 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]">
          <button type="button" onClick={() => setMode("login")} className={`py-2 rounded-lg text-xs font-bold ${mode === "login" ? "bg-[#0f4c5c] text-white" : "text-[#0f4c5c]"}`}>Login</button>
          <button type="button" onClick={() => setMode("register")} className={`py-2 rounded-lg text-xs font-bold ${mode === "register" ? "bg-[#0f4c5c] text-white" : "text-[#0f4c5c]"}`}>Register</button>
        </div>
        <form onSubmit={handleSubmit} className="mt-4 space-y-3 text-xs">
          <input type="tel" maxLength={10} required value={mobile} onChange={(e) => setMobile(e.target.value)} placeholder="10-Digit Mobile (9830012345)" className="w-full px-4 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
          <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" className="w-full px-4 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
          <button type="submit" className="w-full py-3 rounded-xl bg-[#e36414] text-white font-bold">{mode === "login" ? "Login" : "Register & Continue"}</button>
        </form>
        <button type="button" onClick={() => onSuccess("9830012345")} className="mt-3 w-full py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] text-xs font-bold">
          Demo Login (9830012345 / uraan123)
        </button>
      </div>
    </div>
  );
}

function PackageBookingModal({ pkg, aboutProfile, customerMobile, onClose, onConfirmBooking }) {
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState(customerMobile || "");
  const [travelDate, setTravelDate] = useState(getTodayDate());
  const [guests, setGuests] = useState(2);
  const [paymentMethod, setPaymentMethod] = useState("UPI");
  const [confirmed, setConfirmed] = useState(null);
  const pr = calcPackagePricing(pkg.mrp, pkg.discountPercent, guests);

  const handlePay = (e) => {
    e.preventDefault();
    const code = generateBookingCode();
    const bkg = {
      id: "bkg-" + Date.now(),
      bookingCode: code,
      invoiceNumber: generateInvoiceNo(code),
      packageId: pkg.id,
      packageTitle: pkg.title,
      duration: pkg.duration,
      customerName: name.trim(),
      customerMobile: mobile.trim(),
      travelDate,
      guests: Number(guests) || 1,
      baseMrpTotal: pr.baseMrpTotal,
      discountPercent: pr.discPct,
      discountAmount: pr.discountAmount,
      taxableAmount: pr.taxableAmount,
      cgstAmount: pr.cgstAmount,
      sgstAmount: pr.sgstAmount,
      gstAmount: pr.gstAmount,
      totalAmount: pr.totalAmount,
      paymentMethod,
      paymentStatus: paymentMethod === "Pay at Office" ? "Pending" : "Paid",
      status: "Confirmed",
      source: "Customer",
      createdAt: getTodayDate()
    };
    onConfirmBooking(bkg);
    setConfirmed(bkg);
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0f4c5c]/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-4xl w-full max-h-[92vh] overflow-y-auto shadow-2xl relative p-6 sm:p-8">
        <button type="button" onClick={onClose} className="absolute top-4 right-4 w-9 h-9 rounded-full bg-[#faf7f2] flex items-center justify-center"><IconClose className="w-4 h-4" /></button>
        <h2 className="text-2xl font-extrabold text-[#0f4c5c] pr-10">{pkg.title}</h2>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-5">
          <div className="space-y-3 text-xs">
            <h3 className="text-sm font-extrabold">Itinerary</h3>
            {(pkg.itinerary || []).map((d, i) => <div key={i} className="p-3 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]">{d}</div>)}
          </div>
          {confirmed ? (
            <div className="p-6 rounded-2xl bg-emerald-50 border border-emerald-200 text-center space-y-3">
              <div className="flex justify-center"><BrandLogo profile={aboutProfile} size="sm" dark={false} showTagline={false} /></div>
              <h3 className="text-xl font-extrabold text-[#0f4c5c]">Booking Confirmed!</h3>
              <p className="text-xs">Ticket: <strong>{confirmed.bookingCode}</strong> • Total: <strong>{formatINR(confirmed.totalAmount)}</strong></p>
              <button type="button" onClick={() => printTaxInvoicePdf(confirmed, aboutProfile)} className="w-full py-3 rounded-xl bg-[#0f4c5c] text-white text-xs font-bold">Download PDF Tax Invoice</button>
            </div>
          ) : (
            <form onSubmit={handlePay} className="p-5 rounded-2xl bg-[#faf7f2] border border-[#e8e2d9] space-y-3 text-xs">
              <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Traveller Full Name *" className="w-full px-3 py-2 rounded-xl bg-white border border-[#e8e2d9]" />
              <input type="tel" required pattern="[0-9]{10}" maxLength={10} value={mobile} onChange={(e) => setMobile(e.target.value)} placeholder="10-Digit Mobile *" className="w-full px-3 py-2 rounded-xl bg-white border border-[#e8e2d9]" />
              <div className="grid grid-cols-2 gap-2">
                <input type="date" required min={getTodayDate()} value={travelDate} onChange={(e) => setTravelDate(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-[#e8e2d9]" />
                <input type="number" min={1} max={25} required value={guests} onChange={(e) => setGuests(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-[#e8e2d9]" />
              </div>
              <div className="p-3 rounded-xl bg-white border border-[#e8e2d9] space-y-1">
                <div className="flex justify-between"><span>Base MRP</span><span>{formatINR(pr.baseMrpTotal)}</span></div>
                <div className="flex justify-between text-emerald-700"><span>Discount ({pr.discPct}%)</span><span>-{formatINR(pr.discountAmount)}</span></div>
                <div className="flex justify-between"><span>GST (5%)</span><span>{formatINR(pr.gstAmount)}</span></div>
                <div className="flex justify-between font-extrabold text-sm border-t pt-1"><span>Grand Total</span><span className="text-[#e36414]">{formatINR(pr.totalAmount)}</span></div>
              </div>
              <div className="grid grid-cols-2 gap-2 font-bold">
                {["UPI", "Card", "Net Banking", "Pay at Office"].map((m) => (
                  <button key={m} type="button" onClick={() => setPaymentMethod(m)} className={`py-2 rounded-xl border ${paymentMethod === m ? "bg-[#0f4c5c] text-white border-[#0f4c5c]" : "bg-white border-[#e8e2d9]"}`}>{m}</button>
                ))}
              </div>
              {paymentMethod === "UPI" && <UpiQrSvg />}
              <button type="submit" className="w-full py-3 rounded-xl bg-[#e36414] text-white font-bold">Confirm &amp; Pay {formatINR(pr.totalAmount)}</button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

function CustomTourRequestModal({ defaultMobile, onClose, onSubmit }) {
  const [fullName, setFullName] = useState("");
  const [mobile, setMobile] = useState(defaultMobile || "");
  const [pickupCity, setPickupCity] = useState("");
  const [destinations, setDestinations] = useState("");
  const [startDate, setStartDate] = useState(getTodayDate());
  const [endDate, setEndDate] = useState(getTodayDate());
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);
  const [notes, setNotes] = useState("");
  const [sentId, setSentId] = useState("");
  const dn = calcDaysNights(startDate, endDate);

  return (
    <div className="fixed inset-0 z-50 bg-[#0f4c5c]/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-8 shadow-2xl relative">
        <button type="button" onClick={onClose} className="absolute top-4 right-4 w-8 h-8 rounded-full bg-[#faf7f2] flex items-center justify-center"><IconClose className="w-4 h-4" /></button>
        {sentId ? (
          <div className="text-center py-6 space-y-3">
            <h3 className="text-2xl font-extrabold text-[#0f4c5c]">Request Submitted!</h3>
            <p className="text-xs">Request ID: <strong>{sentId}</strong>. Check <strong>My Bookings → My Custom Plans</strong> for updates.</p>
            <button type="button" onClick={onClose} className="px-6 py-2.5 rounded-xl bg-[#0f4c5c] text-white text-xs font-bold">Done</button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const requestId = generateRequestId();
              onSubmit({
                id: "req-" + Date.now(),
                requestId,
                fullName: fullName.trim(),
                mobile: mobile.trim(),
                pickupCity: pickupCity.trim(),
                destinations: destinations.trim(),
                startDate,
                endDate,
                durationLabel: dn ? dn.label : "Custom",
                adults: Number(adults) || 2,
                children: Number(children) || 0,
                hotelCategory: "3-Star Boutique",
                transport: "Private AC SUV",
                mealPlan: "Breakfast & Dinner (MAP)",
                notes: notes.trim(),
                status: "Pending",
                adminReply: "",
                revisionNote: "",
                createdAt: getTodayDate(),
                customPlan: null
              });
              setSentId(requestId);
            }}
            className="space-y-3 text-xs"
          >
            <h2 className="text-2xl font-extrabold text-[#0f4c5c]">Plan Your Own Tour</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Full Name *" className="px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
              <input type="tel" required pattern="[0-9]{10}" maxLength={10} value={mobile} onChange={(e) => setMobile(e.target.value)} placeholder="10-Digit Mobile *" className="px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
              <input type="text" required value={pickupCity} onChange={(e) => setPickupCity(e.target.value)} placeholder="Pickup City *" className="px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
              <input type="text" required value={destinations} onChange={(e) => setDestinations(e.target.value)} placeholder="Destinations *" className="px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
              <input type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} className="px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
              <input type="date" required min={startDate} value={endDate} onChange={(e) => setEndDate(e.target.value)} className="px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
              <input type="number" min={1} value={adults} onChange={(e) => setAdults(e.target.value)} placeholder="Adults" className="px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
              <input type="number" min={0} value={children} onChange={(e) => setChildren(e.target.value)} placeholder="Children" className="px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
            </div>
            <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Special wishes or hotel preferences..." className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
            <button type="submit" className="w-full py-3 rounded-xl bg-[#e36414] text-white font-bold">Submit Custom Tour Request</button>
          </form>
        )}
      </div>
    </div>
  );
}

function MyBookingsDrawer({ tab, setTab, bookings, requests, aboutProfile, onClose, onCancelBooking, onViewProposal }) {
  return (
    <div className="fixed inset-0 z-50 bg-[#0f4c5c]/60 backdrop-blur-sm flex justify-end">
      <div className="bg-white w-full max-w-lg h-full overflow-y-auto p-6 shadow-2xl">
        <div className="flex items-center justify-between pb-4 border-b border-[#e8e2d9]">
          <h2 className="text-xl font-extrabold text-[#0f4c5c]">My Trips &amp; Plans</h2>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-full bg-[#faf7f2] flex items-center justify-center"><IconClose className="w-4 h-4" /></button>
        </div>
        <div className="grid grid-cols-2 gap-2 my-4 p-1 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] text-xs font-bold">
          <button type="button" onClick={() => setTab("bookings")} className={`py-2 rounded-lg ${tab === "bookings" ? "bg-[#0f4c5c] text-white" : ""}`}>Booked Packages ({bookings.length})</button>
          <button type="button" onClick={() => setTab("plans")} className={`py-2 rounded-lg ${tab === "plans" ? "bg-[#0f4c5c] text-white" : ""}`}>My Custom Plans ({requests.length})</button>
        </div>
        {tab === "bookings" ? (
          <div className="space-y-3 text-xs">
            {bookings.map((b) => (
              <div key={b.id} className="p-4 rounded-2xl bg-[#faf7f2] border border-[#e8e2d9] space-y-2">
                <div className="flex justify-between"><strong>{b.bookingCode}</strong><StatusBadge status={b.status} /></div>
                <p className="font-extrabold text-sm">{b.packageTitle}</p>
                <div className="flex gap-2">
                  <button type="button" onClick={() => printTaxInvoicePdf(b, aboutProfile)} className="px-3 py-1.5 rounded-lg bg-[#0f4c5c] text-white font-bold">PDF Invoice</button>
                  {b.status !== "Cancelled" && <button type="button" onClick={() => onCancelBooking(b.id)} className="px-3 py-1.5 rounded-lg bg-red-100 text-red-700 font-bold">Cancel</button>}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-3 text-xs">
            {requests.map((r) => (
              <div key={r.id} className="p-4 rounded-2xl bg-[#faf7f2] border border-[#e8e2d9] space-y-2">
                <div className="flex justify-between"><strong>{r.requestId}</strong><StatusBadge status={r.status} /></div>
                <p className="font-extrabold text-sm">{r.customPlan ? r.customPlan.planTitle : r.destinations}</p>
                {r.customPlan && <button type="button" onClick={() => onViewProposal(r)} className="px-3 py-1.5 rounded-lg bg-[#e36414] text-white font-bold">View Proposal &amp; Book</button>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function CustomerProposalModal({ req, aboutProfile, onClose, onRequestRevision, onAcceptPlan }) {
  const [revNote, setRevNote] = useState("");
  const plan = req.customPlan;
  if (!plan) return null;
  const pr = calcPlanPricing(plan.baseCost, plan.discountType, plan.discountValue, plan.gstRate);

  return (
    <div className="fixed inset-0 z-50 bg-[#0f4c5c]/75 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-3xl w-full max-h-[92vh] overflow-y-auto p-6 sm:p-8 shadow-2xl relative space-y-4 text-xs">
        <button type="button" onClick={onClose} className="absolute top-4 right-4 w-8 h-8 rounded-full bg-[#faf7f2] flex items-center justify-center"><IconClose className="w-4 h-4" /></button>
        <h2 className="text-2xl font-extrabold text-[#0f4c5c] pr-8">{plan.planTitle}</h2>
        <div className="space-y-2">
          {(plan.itinerary || []).map((d, i) => (
            <div key={i} className="p-3 rounded-xl bg-[#faf7f2] border-l-4 border-[#e36414]">
              <strong>Day {d.day}: {d.title}</strong>
              <p className="mt-1">{d.details}</p>
            </div>
          ))}
        </div>
        <div className="p-4 rounded-xl bg-[#fff3e8] flex flex-wrap justify-between items-center gap-3">
          <span className="text-xl font-extrabold text-[#0f4c5c]">{formatINR(pr.grandTotal)}</span>
          <div className="flex gap-2">
            <button type="button" onClick={() => printCustomPlanPdf(req, aboutProfile)} className="px-4 py-2 rounded-xl bg-white border border-[#0f4c5c] font-bold">Print PDF</button>
            {req.status !== "Confirmed" && <button type="button" onClick={onAcceptPlan} className="px-4 py-2 rounded-xl bg-[#e36414] text-white font-bold">Accept &amp; Book</button>}
          </div>
        </div>
        {req.status !== "Confirmed" && (
          <div className="flex gap-2">
            <input type="text" value={revNote} onChange={(e) => setRevNote(e.target.value)} placeholder="Request changes..." className="flex-1 px-3 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
            <button type="button" onClick={() => { if (revNote.trim()) onRequestRevision(req.id, revNote.trim()); }} className="px-4 py-2 rounded-xl bg-[#0f4c5c] text-white font-bold">Send Note</button>
          </div>
        )}
      </div>
    </div>
  );
}

function AcceptPlanPaymentModal({ req, aboutProfile, onClose, onConfirm }) {
  const [method, setMethod] = useState("UPI");
  const [paidBooking, setPaidBooking] = useState(null);
  const pr = calcPlanPricing(req.customPlan.baseCost, req.customPlan.discountType, req.customPlan.discountValue, req.customPlan.gstRate);

  return (
    <div className="fixed inset-0 z-[60] bg-[#0f4c5c]/75 flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl relative space-y-4 text-xs">
        <button type="button" onClick={onClose} className="absolute top-4 right-4 w-8 h-8 rounded-full bg-[#faf7f2] flex items-center justify-center"><IconClose className="w-4 h-4" /></button>
        {paidBooking ? (
          <div className="text-center space-y-3">
            <h3 className="text-xl font-extrabold text-[#0f4c5c]">Custom Plan Confirmed!</h3>
            <p>Ticket: <strong>{paidBooking.bookingCode}</strong></p>
            <button type="button" onClick={() => printTaxInvoicePdf(paidBooking, aboutProfile)} className="w-full py-2.5 rounded-xl bg-[#0f4c5c] text-white font-bold">Download PDF Invoice</button>
          </div>
        ) : (
          <>
            <h3 className="text-xl font-extrabold text-[#0f4c5c]">Pay {formatINR(pr.grandTotal)}</h3>
            <div className="grid grid-cols-2 gap-2 font-bold">
              {["UPI", "Card", "Net Banking", "Pay at Office"].map((m) => (
                <button key={m} type="button" onClick={() => setMethod(m)} className={`py-2 rounded-xl border ${method === m ? "bg-[#0f4c5c] text-white border-[#0f4c5c]" : "bg-white border-[#e8e2d9]"}`}>{m}</button>
              ))}
            </div>
            {method === "UPI" && <UpiQrSvg />}
            <button type="button" onClick={() => setPaidBooking(onConfirm(req, method))} className="w-full py-3 rounded-xl bg-[#e36414] text-white font-bold">Confirm &amp; Pay</button>
          </>
        )}
      </div>
    </div>
  );
}

function AboutUsPage({ profile, notes, onBack, onOpenNote, onOpenCustomTour }) {
  const [noteQuery, setNoteQuery] = useState("");
  const [noteCategory, setNoteCategory] = useState("All");
  const categories = ["All", "Travel Guide", "Packing Tips", "Updates"];
  const filteredNotes = notes.filter((n) => {
    const q = noteQuery.trim().toLowerCase();
    const matchCat = noteCategory === "All" || n.category === noteCategory;
    const matchQ =
      !q ||
      String(n.title || "").toLowerCase().includes(q) ||
      String(n.summary || "").toLowerCase().includes(q) ||
      String(n.category || "").toLowerCase().includes(q);
    return matchCat && matchQ;
  });

  const highlights = Array.isArray(profile.highlights) && profile.highlights.length > 0
    ? profile.highlights
    : DEFAULT_ABOUT_PROFILE.highlights;
  const strengths = Array.isArray(profile.strengths) && profile.strengths.length > 0
    ? profile.strengths
    : DEFAULT_ABOUT_PROFILE.strengths;

  return (
    <main className="flex-1 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-10 w-full">
      <button type="button" onClick={onBack} className="text-xs font-bold text-[#e36414] hover:underline">← Back to Packages</button>

      {/* UPPER HALF: AGENCY OVERVIEW, MISSION, STATS, STRENGTHS & CONTACT */}
      <div className="space-y-6">
        <div className="bg-white rounded-3xl border border-[#e8e2d9] p-6 sm:p-10 shadow-sm space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-3 max-w-2xl">
              <BrandLogo profile={profile} size="lg" dark={false} showTagline={true} />
              <p className="text-sm text-[#0f4c5c]/80 leading-relaxed">{profile.bio}</p>
              {profile.mission && (
                <p className="text-xs text-[#0f4c5c]/70 border-l-4 border-[#e36414] pl-3 italic">
                  <strong>Our Mission:</strong> {profile.mission}
                </p>
              )}
            </div>
            <button type="button" onClick={onOpenCustomTour} className="px-6 py-3 rounded-xl bg-[#e36414] hover:bg-[#c8550e] text-white text-xs font-bold whitespace-nowrap shadow self-start md:self-center">
              Plan a Trip With Us →
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-[#e8e2d9]">
            {highlights.map((h, i) => (
              <div key={i} className="p-4 rounded-2xl bg-[#faf7f2] border border-[#e8e2d9] text-center">
                <div className="text-xl sm:text-2xl font-extrabold text-[#0f4c5c]">{h.value}</div>
                <div className="text-[11px] font-bold text-[#0f4c5c]/65 mt-0.5">{h.label}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white rounded-3xl border border-[#e8e2d9] p-6 shadow-sm space-y-3">
            <h3 className="text-lg font-extrabold text-[#0f4c5c]">Why Travel With Us</h3>
            <ul className="space-y-2 text-xs text-[#0f4c5c]/80">
              {strengths.map((s, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="text-[#e36414] font-extrabold">•</span>
                  <span>{s}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="bg-white rounded-3xl border border-[#e8e2d9] p-6 shadow-sm space-y-2.5 text-xs text-[#0f4c5c]/80">
            <h3 className="text-lg font-extrabold text-[#0f4c5c]">Contact Details</h3>
            <p><strong>Address:</strong> {profile.address}</p>
            <p><strong>Phone:</strong> {profile.phone}</p>
            <p><strong>Email:</strong> {profile.email}</p>
            {profile.hours && <p><strong>Hours:</strong> {profile.hours}</p>}
            {profile.gstin && <p><strong>GSTIN:</strong> {profile.gstin}</p>}
          </div>
        </div>
      </div>

      {/* LOWER HALF: LARGE FOUNDER PHOTO + COMPACT NOTES DIRECTLY UNDERNEATH */}
      <section className="bg-gradient-to-b from-white to-[#f5efe6] rounded-3xl border border-[#e8e2d9] p-6 sm:p-10 shadow-sm space-y-8">
        <div className="text-center space-y-1.5">
          <span className="inline-block px-3 py-1 rounded-full bg-[#fff3e8] text-[#e36414] text-[11px] font-bold uppercase tracking-widest">
            Founder &amp; Travel Guides
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0f4c5c]">
            Meet Our Founder
          </h2>
        </div>

        <FounderPortrait profile={profile} size="large" />

        <div className="pt-6 border-t border-[#e8e2d9] space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 max-w-4xl mx-auto">
            <div className="flex flex-wrap gap-1.5">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setNoteCategory(cat)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-bold border ${
                    noteCategory === cat ? "bg-[#0f4c5c] text-white border-[#0f4c5c]" : "bg-white border-[#e8e2d9] text-[#0f4c5c]"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={noteQuery}
              onChange={(e) => setNoteQuery(e.target.value)}
              placeholder="Search notes..."
              className="px-3 py-1.5 rounded-xl bg-white border border-[#e8e2d9] text-xs w-full sm:w-52"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-w-4xl mx-auto">
            {filteredNotes.map((n) => (
              <article
                key={n.id}
                onClick={() => onOpenNote(n)}
                className="cursor-pointer bg-white rounded-2xl border border-[#e8e2d9] p-3.5 shadow-sm hover:shadow-md hover:border-[#e36414]/40 transition-all flex gap-3 items-start"
              >
                {n.coverImage ? (
                  <img
                    src={n.coverImage}
                    alt={n.title}
                    onError={(e) => { e.currentTarget.style.display = "none"; }}
                    className="w-12 h-12 rounded-xl object-cover shrink-0 bg-slate-100"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-[#fff3e8] text-[#e36414] flex items-center justify-center shrink-0 text-xs font-extrabold">
                    NOTE
                  </div>
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {n.pinned && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-bold uppercase">
                        Pinned
                      </span>
                    )}
                    <span className="text-[10px] font-bold uppercase text-[#e36414]">{n.category}</span>
                  </div>
                  <h4 className="text-xs font-extrabold text-[#0f4c5c] leading-snug line-clamp-1">{n.title}</h4>
                  <p className="text-[11px] text-[#0f4c5c]/70 leading-snug line-clamp-2">{n.summary}</p>
                  <div className="flex items-center justify-between pt-0.5 text-[10px] text-[#0f4c5c]/55">
                    <span>{n.createdAt}</span>
                    <span className="font-bold text-[#e36414]">Read →</span>
                  </div>
                </div>
              </article>
            ))}
          </div>
          {filteredNotes.length === 0 && (
            <p className="text-center text-xs text-[#0f4c5c]/60 py-4">No notes match your search.</p>
          )}
        </div>
      </section>
    </main>
  );
}

function NoteReaderModal({ note, onClose }) {
  const handleDownloadTxt = () => {
    try {
      const body = `${note.title}\nCategory: ${note.category}\nDate: ${note.createdAt}\n\n${note.summary}\n\n${note.content}`;
      const blob = new Blob([body], { type: "text/plain;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${String(note.title || "uraan-note").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.txt`;
      a.click();
    } catch (e) {
      // Ignore download errors gracefully
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0f4c5c]/70 flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-xl w-full max-h-[88vh] overflow-y-auto p-6 sm:p-8 shadow-2xl relative space-y-4">
        <button type="button" onClick={onClose} className="absolute top-4 right-4 w-8 h-8 rounded-full bg-[#faf7f2] flex items-center justify-center">
          <IconClose className="w-4 h-4" />
        </button>
        {note.coverImage && (
          <img
            src={note.coverImage}
            alt={note.title}
            onError={(e) => { e.currentTarget.style.display = "none"; }}
            className="w-full h-44 object-cover rounded-2xl border border-[#e8e2d9]"
          />
        )}
        <span className="text-[11px] font-bold uppercase text-[#e36414]">
          {note.category} • {note.createdAt}
        </span>
        <h2 className="text-2xl font-extrabold text-[#0f4c5c]">{note.title}</h2>
        <p className="text-sm text-[#0f4c5c]/85 whitespace-pre-line leading-relaxed">{note.content}</p>
        <div className="pt-3 border-t border-[#e8e2d9] flex justify-end gap-2">
          <button
            type="button"
            onClick={handleDownloadTxt}
            className="px-4 py-2 rounded-xl bg-[#0f4c5c] hover:bg-[#e36414] text-white text-xs font-bold"
          >
            Download .txt
          </button>
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] text-[#0f4c5c] text-xs font-bold">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function RetailerPortalView({ aboutProfile, retailers, setRetailers, retailerSession, setRetailerSession, packages, bookings, onConfirmBooking, onSyncDoc, showToast }) {
  const [mobile, setMobile] = useState("");
  const [password, setPassword] = useState("");
  const retailer = retailers.find((r) => r.mobile === retailerSession);

  if (!retailer) {
    return (
      <div className="max-w-md mx-auto px-4 py-14">
        <div className="bg-white rounded-3xl border border-[#e8e2d9] shadow-lg p-7 space-y-4 text-xs">
          <BrandLogo profile={aboutProfile} size="sm" dark={false} showTagline={false} />
          <h2 className="text-2xl font-extrabold text-[#0f4c5c]">Retailer B2B Login</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const found = retailers.find((r) => r.mobile === mobile.trim() && r.password === password);
              if (!found) { showToast("Invalid retailer credentials.", "error"); return; }
              setRetailerSession(found.mobile);
            }}
            className="space-y-3"
          >
            <input type="tel" maxLength={10} required value={mobile} onChange={(e) => setMobile(e.target.value)} placeholder="10-Digit Mobile" className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
            <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9]" />
            <button type="submit" className="w-full py-3 rounded-xl bg-[#e36414] text-white font-bold">Login as Retailer</button>
          </form>
          <button type="button" onClick={() => setRetailerSession("9876543210")} className="w-full py-2.5 rounded-xl bg-[#faf7f2] border border-[#e8e2d9] font-bold">
            Demo Retailer (9876543210 / retailer123)
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-extrabold text-[#0f4c5c]">{retailer.agencyName}</h1>
        <button type="button" onClick={() => setRetailerSession("")} className="px-4 py-2 rounded-xl bg-white border border-[#e8e2d9] text-xs font-bold">Logout</button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-[#e8e2d9]"><p className="text-xs font-bold text-[#0f4c5c]/60">Wallet</p><p className="text-2xl font-extrabold text-emerald-700">{formatINR(retailer.walletBalance)}</p></div>
        <div className="bg-white p-5 rounded-2xl border border-[#e8e2d9]"><p className="text-xs font-bold text-[#0f4c5c]/60">Commission</p><p className="text-2xl font-extrabold text-[#e36414]">{retailer.commissionPercent}%</p></div>
        <div className="bg-white p-5 rounded-2xl border border-[#e8e2d9]"><p className="text-xs font-bold text-[#0f4c5c]/60">Bookings</p><p className="text-2xl font-extrabold">{bookings.filter((b) => b.retailerMobile === retailer.mobile).length}</p></div>
      </div>
    </div>
  );
}