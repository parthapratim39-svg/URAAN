import React, { useState, useEffect, useMemo, useRef } from 'react';

// ============================================================================
// VERSIONED LOCALSTORAGE KEYS & SAFE HELPERS
// ============================================================================
const KEYS = {
  PACKAGES: 'uraan_v4_packages',
  BOOKINGS: 'uraan_v4_bookings',
  CUSTOMERS: 'uraan_v4_customers',
  RETAILERS: 'uraan_v4_retailers',
  CUSTOM_REQUESTS: 'uraan_v4_custom_requests',
  FIREBASE_CONFIG: 'uraan_v4_firebase_config',
  CUSTOMER_SESSION: 'uraan_v4_customer_session',
  RETAILER_SESSION: 'uraan_v4_retailer_session',
  ADMIN_SESSION: 'uraan_v4_admin_session'
};

const FS_COLLECTIONS = {
  packages: 'packages',
  bookings: 'bookings',
  customers: 'customers',
  retailers: 'retailers',
  customRequests: 'customRequests'
};

const DEFAULT_FB_CONFIG = {
  apiKey: '',
  projectId: '',
  authDomain: '',
  storageBucket: '',
  messagingSenderId: '',
  appId: '',
  connected: false,
  autoSync: true,
  pollSeconds: 0,
  lastSyncedAt: ''
};

function loadStore(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch (err) {
    return fallback;
  }
}

function saveStore(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    // Ignore storage quota errors gracefully
  }
}

function loadString(key, fallback = '') {
  try {
    const val = window.localStorage.getItem(key);
    return val !== null ? val : fallback;
  } catch (err) {
    return fallback;
  }
}

function saveString(key, val) {
  try {
    if (val) window.localStorage.setItem(key, val);
    else window.localStorage.removeItem(key);
  } catch (err) {
    // Ignore storage errors
  }
}

function formatINR(num) {
  return '₹' + Math.round(Number(num) || 0).toLocaleString('en-IN');
}

function getTodayDate(offsetDays = 0) {
  const d = new Date();
  if (offsetDays) d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function calcDaysNights(start, end) {
  if (!start || !end) return null;
  const s = new Date(start);
  const e = new Date(end);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return null;
  const diff = Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24));
  if (diff < 0) return null;
  const nights = Math.max(1, diff);
  return { nights, days: nights + 1, label: `${nights}N / ${nights + 1}D` };
}

function calcDiscountedPrice(mrp, discountPercent) {
  const m = Math.max(0, Number(mrp) || 0);
  const d = Math.min(80, Math.max(0, Number(discountPercent) || 0));
  const savingsPerGuest = Math.round((m * d) / 100);
  return {
    mrp: m,
    discountPercent: d,
    savingsPerGuest,
    finalPrice: m - savingsPerGuest
  };
}

function calcPlanPricing(baseCost, discountType, discountValue, gstRate) {
  const base = Math.max(0, Number(baseCost) || 0);
  const dVal = Math.max(0, Number(discountValue) || 0);
  const rawDiscount =
    discountType === 'amount'
      ? dVal
      : Math.round((base * Math.min(80, dVal)) / 100);
  const discountAmount = Math.min(base, Math.round(rawDiscount));
  const taxableValue = Math.max(0, base - discountAmount);
  const rate = Number(gstRate) || 0;
  const cgstAmount = rate > 0 ? Math.round((taxableValue * (rate / 2)) / 100) : 0;
  const sgstAmount = rate > 0 ? Math.round((taxableValue * (rate / 2)) / 100) : 0;
  const gstAmount = cgstAmount + sgstAmount;
  const grandTotal = taxableValue + gstAmount;
  return {
    baseCost: base,
    discountType,
    discountValue: dVal,
    discountAmount,
    taxableValue,
    gstRate: rate,
    cgstAmount,
    sgstAmount,
    gstAmount,
    grandTotal
  };
}

function generateBookingCode() {
  return `URN-2026-${Math.floor(1000 + Math.random() * 9000)}`;
}

function generateRequestId() {
  return `PLN-2026-${Math.floor(1000 + Math.random() * 9000)}`;
}

function generateInvoiceNo(code) {
  const parts = String(code || '').split('-');
  const tail = parts[parts.length - 1] || String(Math.floor(1000 + Math.random() * 9000));
  return `INV-URN-${tail}`;
}

function compressImageFile(file, maxWidth = 640, quality = 0.65) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// ============================================================================
// FIREBASE CLOUD FIRESTORE REST API HELPERS (ZERO EXTERNAL SDK)
// ============================================================================
function parseFirebaseConfigInput(raw) {
  if (!raw || !raw.trim()) return null;
  const text = raw.trim();
  try {
    const jsonParsed = JSON.parse(text);
    if (jsonParsed && (jsonParsed.apiKey || jsonParsed.projectId)) {
      return jsonParsed;
    }
  } catch (err) {
    // Fallback to regex extraction from JS object literal
  }
  const fields = ['apiKey', 'projectId', 'authDomain', 'storageBucket', 'messagingSenderId', 'appId'];
  const result = {};
  let foundAny = false;
  for (const field of fields) {
    const re = new RegExp(`["']?${field}["']?\\s*[:=]\\s*["']([^"']+)["']`);
    const m = text.match(re);
    if (m && m[1]) {
      result[field] = m[1].trim();
      foundAny = true;
    }
  }
  return foundAny ? result : null;
}

function encodeFsValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => encodeFsValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields = {};
    Object.keys(val).forEach((k) => {
      if (val[k] !== undefined) fields[k] = encodeFsValue(val[k]);
    });
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function decodeFsValue(fsVal) {
  if (!fsVal || typeof fsVal !== 'object') return null;
  if ('nullValue' in fsVal) return null;
  if ('booleanValue' in fsVal) return Boolean(fsVal.booleanValue);
  if ('integerValue' in fsVal) return Number(fsVal.integerValue);
  if ('doubleValue' in fsVal) return Number(fsVal.doubleValue);
  if ('stringValue' in fsVal) return fsVal.stringValue;
  if ('arrayValue' in fsVal) {
    const vals = fsVal.arrayValue && Array.isArray(fsVal.arrayValue.values) ? fsVal.arrayValue.values : [];
    return vals.map((item) => decodeFsValue(item));
  }
  if ('mapValue' in fsVal) {
    const out = {};
    const fields = (fsVal.mapValue && fsVal.mapValue.fields) || {};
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
    if (obj[k] !== undefined) fields[k] = encodeFsValue(obj[k]);
  });
  return { fields };
}

function decodeFsDocument(doc) {
  const out = {};
  const fields = (doc && doc.fields) || {};
  Object.keys(fields).forEach((k) => {
    out[k] = decodeFsValue(fields[k]);
  });
  return out;
}

function fsBaseUrl(cfg) {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/(default)/documents`;
}

async function firestoreTestConnection(cfg) {
  if (!cfg.apiKey || !cfg.projectId) {
    return { ok: false, message: 'Both API Key and Project ID are required.' };
  }
  const url = `${fsBaseUrl(cfg)}/${FS_COLLECTIONS.packages}?pageSize=1&key=${encodeURIComponent(cfg.apiKey)}`;
  try {
    const res = await fetch(url);
    if (res.ok) {
      return { ok: true, message: `Connected! Firestore project "${cfg.projectId}" responded with HTTP ${res.status}.` };
    }
    if (res.status === 400) {
      return { ok: false, message: 'HTTP 400: Invalid API Key or Project ID. Double-check your firebaseConfig.' };
    }
    if (res.status === 403) {
      return { ok: false, message: 'HTTP 403: Permission denied. Enable Firestore Test Mode rules or check security rules.' };
    }
    if (res.status === 404) {
      return { ok: false, message: 'HTTP 404: Firestore database not found. Create Firestore Database in Firebase Console first.' };
    }
    return { ok: false, message: `HTTP ${res.status}: Could not connect to Firestore.` };
  } catch (err) {
    return { ok: false, message: `Network error: ${err.message}` };
  }
}

async function firestoreUpsertDoc(cfg, colName, docId, dataObj) {
  const url = `${fsBaseUrl(cfg)}/${encodeURIComponent(colName)}/${encodeURIComponent(String(docId))}?key=${encodeURIComponent(cfg.apiKey)}`;
  const res = await fetch(url, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(encodeFsDocument(dataObj))
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} writing ${colName}/${docId}`);
  }
  return res.json();
}

async function firestoreDeleteDoc(cfg, colName, docId) {
  const url = `${fsBaseUrl(cfg)}/${encodeURIComponent(colName)}/${encodeURIComponent(String(docId))}?key=${encodeURIComponent(cfg.apiKey)}`;
  const res = await fetch(url, { method: 'DELETE' });
  if (!res.ok && res.status !== 404) {
    throw new Error(`HTTP ${res.status} deleting ${colName}/${docId}`);
  }
}

async function firestoreFetchCollection(cfg, colName) {
  const url = `${fsBaseUrl(cfg)}/${encodeURIComponent(colName)}?pageSize=200&key=${encodeURIComponent(cfg.apiKey)}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} reading ${colName}`);
  }
  const json = await res.json();
  const docs = Array.isArray(json.documents) ? json.documents : [];
  return docs.map((d) => decodeFsDocument(d));
}

// ============================================================================
// PRINT WINDOW PDF GENERATORS
// ============================================================================
function openPrintWindow(title, htmlContent) {
  const fullHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <title>${title}</title>
  <style>
    body { font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #0f4c5c; padding: 28px; background: #fff; margin: 0; }
    .sheet { max-width: 780px; margin: 0 auto; border: 1px solid #d9d2c8; border-radius: 14px; padding: 28px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #0f4c5c; padding-bottom: 14px; margin-bottom: 20px; }
    .brand { font-size: 26px; font-weight: 900; color: #0f4c5c; margin: 0; }
    .sub { color: #e36414; font-size: 11px; font-weight: 800; letter-spacing: 2px; text-transform: uppercase; margin-top: 2px; }
    .meta { text-align: right; font-size: 12px; line-height: 1.5; }
    .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 18px; font-size: 12px; }
    .card { background: #fffaf3; border: 1px solid #e8e2d9; border-radius: 10px; padding: 12px 14px; }
    .label { font-size: 10px; text-transform: uppercase; font-weight: 800; color: #64748b; letter-spacing: 0.6px; margin-bottom: 4px; }
    h2 { font-size: 15px; margin: 18px 0 8px; color: #0f4c5c; border-left: 4px solid #e36414; padding-left: 8px; }
    table { width: 100%; border-collapse: collapse; margin: 10px 0 18px; font-size: 12px; }
    th, td { padding: 9px 10px; border: 1px solid #e2e8f0; text-align: left; vertical-align: top; }
    th { background: #0f4c5c; color: #fff; font-size: 11px; text-transform: uppercase; }
    .right { text-align: right; }
    .total-row td { font-size: 15px; font-weight: 900; color: #e36414; background: #fff7ed; }
    .list { margin: 0; padding-left: 16px; font-size: 12px; line-height: 1.6; }
    .note { background: #fff7ed; border-left: 4px solid #e36414; padding: 10px 14px; font-size: 12px; border-radius: 6px; margin-top: 12px; }
    .footer { margin-top: 24px; padding-top: 12px; border-top: 1px dashed #cbd5e1; font-size: 11px; color: #64748b; text-align: center; }
    @media print { body { padding: 0; } .sheet { border: none; } }
  </style>
</head>
<body>
  <div class="sheet">${htmlContent}</div>
  <script>window.onload = function(){ window.print(); };</script>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=860,height=740');
  if (!win) return false;
  win.document.open();
  win.document.write(fullHtml);
  win.document.close();
  return true;
}

function printTaxInvoicePdf(booking) {
  const cgst = booking.cgstAmount !== undefined ? booking.cgstAmount : Math.round((booking.gstAmount || 0) / 2);
  const sgst = booking.sgstAmount !== undefined ? booking.sgstAmount : Math.round((booking.gstAmount || 0) / 2);
  const html = `
    <div class="header">
      <div>
        <h1 class="brand">URAAN Tours &amp; Travels</h1>
        <div class="sub">Incredible India • Official Tax Invoice</div>
        <div style="font-size:11px;color:#475569;margin-top:4px;">Park Street, Kolkata, West Bengal • GSTIN: 19AAACU1234F1Z5</div>
      </div>
      <div class="meta">
        <div><strong>Invoice No:</strong> ${booking.invoiceNumber || generateInvoiceNo(booking.bookingCode)}</div>
        <div><strong>Booking Code:</strong> ${booking.bookingCode}</div>
        <div><strong>Issue Date:</strong> ${booking.createdAt || getTodayDate()}</div>
        <div><strong>Status:</strong> ${booking.status || 'Confirmed'}</div>
      </div>
    </div>
    <div class="grid2">
      <div class="card">
        <div class="label">Billed To</div>
        <div style="font-size:15px;font-weight:800;">${booking.customerName || ''}</div>
        <div>Mobile: +91 ${booking.customerMobile || ''}</div>
        ${booking.retailerAgency ? `<div>Booked Via: <strong>${booking.retailerAgency}</strong></div>` : ''}
      </div>
      <div class="card">
        <div class="label">Trip &amp; Payment</div>
        <div>Travel Date: <strong>${booking.travelDate || ''}</strong></div>
        <div>Guests: <strong>${booking.guests || 1}</strong> • Duration: <strong>${booking.duration || ''}</strong></div>
        <div>Payment: <strong>${booking.paymentMethod || 'Online'}</strong> (${booking.paymentStatus || 'Paid'})</div>
      </div>
    </div>
    <table>
      <thead><tr><th>Description</th><th class="right">Amount (INR)</th></tr></thead>
      <tbody>
        <tr><td>${booking.packageTitle || ''} — Base Cost</td><td class="right">${formatINR(booking.baseMrpTotal)}</td></tr>
        <tr><td>Discount (${booking.discountPercent || 0}%)</td><td class="right">- ${formatINR(booking.discountAmount)}</td></tr>
        <tr><td><strong>Taxable Value</strong></td><td class="right"><strong>${formatINR(booking.taxableAmount)}</strong></td></tr>
        <tr><td>CGST (2.5%)</td><td class="right">${formatINR(cgst)}</td></tr>
        <tr><td>SGST (2.5%)</td><td class="right">${formatINR(sgst)}</td></tr>
        <tr class="total-row"><td>Grand Total Payable</td><td class="right">${formatINR(booking.totalAmount)}</td></tr>
      </tbody>
    </table>
    <div class="footer">
      Thank you for choosing URAAN Tours &amp; Travels India! Support: +91 98300 12345 • hello@uraantravels.in<br/>
      This is a computer-generated GST Tax Invoice and does not require a physical signature.
    </div>
  `;
  return openPrintWindow(booking.invoiceNumber || 'URAAN-Tax-Invoice', html);
}

function printCustomPlanPdf(req) {
  const plan = req.customPlan;
  if (!plan) return false;
  const pricing = calcPlanPricing(
    plan.baseCost,
    plan.discountType || 'percent',
    plan.discountValue || 0,
    plan.gstRate !== undefined ? plan.gstRate : 5
  );
  const daysRows = (plan.itinerary || [])
    .map(
      (d) => `
      <tr>
        <td style="width:72px;font-weight:800;color:#0f4c5c;">Day ${d.day}</td>
        <td><strong>${d.title || ''}</strong><br/><span style="color:#334155;">${d.details || ''}</span></td>
        <td style="width:130px;">${d.stay || '—'}</td>
        <td style="width:115px;">${d.meals || '—'}</td>
      </tr>`
    )
    .join('');
  const incList = (plan.inclusions || []).map((i) => `<li>${i}</li>`).join('') || '<li>As discussed</li>';
  const excList = (plan.exclusions || []).map((i) => `<li>${i}</li>`).join('') || '<li>Personal expenses</li>';
  const dn = calcDaysNights(plan.startDate || req.startDate, plan.endDate || req.endDate);
  const durLabel = dn ? dn.label : req.durationLabel || 'Flexible';

  const html = `
    <div class="header">
      <div>
        <h1 class="brand">URAAN Tours &amp; Travels</h1>
        <div class="sub">Customised Tour Plan &amp; Quotation</div>
        <div style="font-size:11px;color:#475569;margin-top:4px;">Park Street, Kolkata, West Bengal • +91 98300 12345</div>
      </div>
      <div class="meta">
        <div><strong>Plan Code:</strong> ${req.requestId}</div>
        <div><strong>Prepared For:</strong> ${req.fullName}</div>
        <div><strong>Mobile:</strong> +91 ${req.mobile}</div>
        <div><strong>Valid Till:</strong> ${plan.validTill || '7 Days from Issue'}</div>
      </div>
    </div>
    <div class="card" style="margin-bottom:16px;">
      <div class="label">Customised Package Title</div>
      <div style="font-size:18px;font-weight:900;color:#0f4c5c;">${plan.planTitle || req.destinations}</div>
      <div style="font-size:12px;color:#475569;margin-top:4px;">
        <strong>Destinations:</strong> ${plan.destinations || req.destinations} &nbsp;|&nbsp;
        <strong>Pickup/Drop:</strong> ${plan.pickupDrop || req.pickupCity} &nbsp;|&nbsp;
        <strong>Duration:</strong> ${durLabel}
      </div>
    </div>
    <div class="grid2">
      <div class="card">
        <div class="label">Travel Dates &amp; Guests</div>
        <div>Dates: <strong>${plan.startDate || req.startDate}</strong> to <strong>${plan.endDate || req.endDate || 'TBD'}</strong></div>
        <div>Guests: <strong>${plan.adults || req.adults || 1} Adult(s), ${plan.children || req.children || 0} Child</strong></div>
        <div>Meals: <strong>${plan.mealPlan || req.mealPlan}</strong></div>
      </div>
      <div class="card">
        <div class="label">Hotel &amp; Transport</div>
        <div>Hotel: <strong>${plan.hotelDetails || req.hotelCategory}</strong></div>
        <div>Vehicle: <strong>${plan.transportDetails || req.transport}</strong></div>
        <div>Status: <strong>${req.status}</strong></div>
      </div>
    </div>
    <h2>Day-by-Day Itinerary</h2>
    <table>
      <thead><tr><th>Day</th><th>Sightseeing &amp; Plan</th><th>Stay / Hotel</th><th>Meals</th></tr></thead>
      <tbody>${daysRows}</tbody>
    </table>
    <div class="grid2">
      <div class="card">
        <div class="label" style="color:#047857;">Inclusions</div>
        <ul class="list">${incList}</ul>
      </div>
      <div class="card">
        <div class="label" style="color:#b91c1c;">Exclusions</div>
        <ul class="list">${excList}</ul>
      </div>
    </div>
    <h2>Itemised Cost Breakdown</h2>
    <table>
      <thead><tr><th>Component</th><th class="right">Amount (INR)</th></tr></thead>
      <tbody>
        <tr><td>Base Package Subtotal</td><td class="right">${formatINR(pricing.baseCost)}</td></tr>
        <tr><td>Special Discount (${pricing.discountType === 'percent' ? `${pricing.discountValue}%` : 'Flat ₹'})</td><td class="right">- ${formatINR(pricing.discountAmount)}</td></tr>
        <tr><td><strong>Taxable Value</strong></td><td class="right"><strong>${formatINR(pricing.taxableValue)}</strong></td></tr>
        ${
          pricing.gstRate > 0
            ? `<tr><td>CGST (${pricing.gstRate / 2}%)</td><td class="right">${formatINR(pricing.cgstAmount)}</td></tr>
               <tr><td>SGST (${pricing.gstRate / 2}%)</td><td class="right">${formatINR(pricing.sgstAmount)}</td></tr>`
            : `<tr><td>GST</td><td class="right">Inclusive / ₹0</td></tr>`
        }
        <tr class="total-row"><td>Grand Total Quotation</td><td class="right">${formatINR(pricing.grandTotal)}</td></tr>
      </tbody>
    </table>
    ${plan.advanceNote ? `<div style="font-size:12px;margin-bottom:8px;"><strong>Booking Advance:</strong> ${plan.advanceNote}</div>` : ''}
    ${req.adminReply ? `<div class="note"><strong>Admin Personal Note:</strong> ${req.adminReply}</div>` : ''}
    <div class="footer">
      Terms &amp; Conditions: Rates subject to availability at confirmation. Cancellation up to 7 days before travel.<br/>
      URAAN Tours &amp; Travels India • hello@uraantravels.in • +91 98300 12345
    </div>
  `;
  return openPrintWindow(`URAAN-Plan-${req.requestId}`, html);
}

// ============================================================================
// PRE-SEEDED DATA
// ============================================================================
const SEED_PACKAGES = [
  {
    id: 'pkg-darjeeling',
    title: 'Darjeeling Queen of Hills',
    destination: 'Darjeeling, West Bengal',
    category: 'Hills',
    duration: '3N / 4D',
    mrp: 12500,
    discountPercent: 15,
    description: 'Golden Kanchenjunga sunrises, heritage Toy Train rides, and tranquil walks through lush Himalayan tea gardens.',
    itinerary: [
      'Day 1: Arrival at NJP/Bagdogra, scenic drive to Darjeeling & Mall Road evening stroll.',
      'Day 2: Early morning Tiger Hill sunrise, Ghoom Monastery, Batasia Loop & local sights.',
      'Day 3: Happy Valley Tea Estate, Himalayan Mountaineering Institute & Peace Pagoda.',
      'Day 4: Breakfast at hotel and drop to NJP/Bagdogra.'
    ],
    inclusions: ['3 Nights Boutique Hotel', 'Daily Breakfast & Dinner', 'Private AC Cab', 'All Sightseeing & Tolls'],
    imageUrl: 'https://images.unsplash.com/photo-1544735716-392fe2489ffa?auto=format&fit=crop&w=900&q=80',
    active: true
  },
  {
    id: 'pkg-shimla-manali',
    title: 'Shimla & Manali Snow Trail',
    destination: 'Himachal Pradesh',
    category: 'Hills',
    duration: '5N / 6D',
    mrp: 19500,
    discountPercent: 15,
    description: 'Snow-capped Himalayan valleys, Solang Valley adventures, Atal Tunnel, and the charming Ridge of Shimla.',
    itinerary: [
      'Day 1: Chandigarh to Shimla drive & evening walk at The Ridge.',
      'Day 2: Kufri excursion & Jakhoo Temple visit.',
      'Day 3: Scenic drive to Manali via Kullu Valley & Pandoh Dam.',
      'Day 4: Full-day Solang Valley & Atal Tunnel excursion.',
      'Day 5: Hadimba Temple, Vashisht Hot Springs & Old Manali.',
      'Day 6: Breakfast & departure to Chandigarh.'
    ],
    inclusions: ['5 Nights 3-Star Hotels', 'Breakfast & Dinner', 'Private Cab for 6 Days', 'Driver Allowance & Taxes'],
    imageUrl: 'https://images.unsplash.com/photo-1626621341517-bbf3d9990a23?auto=format&fit=crop&w=900&q=80',
    active: true
  },
  {
    id: 'pkg-digha',
    title: 'Digha Coastal Escape',
    destination: 'Digha, West Bengal',
    category: 'Beach',
    duration: '2N / 3D',
    mrp: 6500,
    discountPercent: 12,
    description: 'Golden Bay of Bengal beaches, Mandarmani Marine Drive, Shankarpur fishing harbour, and fresh coastal seafood.',
    itinerary: [
      'Day 1: Arrival in Digha, beach resort check-in & sunset walk at Old Digha beach.',
      'Day 2: Mandarmani, Shankarpur & New Digha Marine Aquarium sightseeing.',
      'Day 3: Coastal breakfast, souvenir shopping & departure.'
    ],
    inclusions: ['2 Nights Beach Resort', 'Daily Breakfast', 'Private AC Car', 'Welcome Drink'],
    imageUrl: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=900&q=80',
    active: true
  },
  {
    id: 'pkg-netarhat',
    title: 'Netarhat Queen of Chotanagpur',
    destination: 'Netarhat, Jharkhand',
    category: 'Hills',
    duration: '2N / 3D',
    mrp: 8200,
    discountPercent: 10,
    description: 'Serene pine forests, Koel View Point sunrises, Magnolia Point sunsets, and refreshing Chotanagpur waterfalls.',
    itinerary: [
      'Day 1: Pickup from Ranchi, plateau drive to Netarhat & Magnolia Point sunset.',
      'Day 2: Koel View Point sunrise, Upper Ghaghri Falls, Netarhat Dam & Pine Forest trail.',
      'Day 3: Morning nature walk & return drop to Ranchi.'
    ],
    inclusions: ['2 Nights Hilltop Resort', 'Breakfast & Dinner', 'Private SUV Transfers', 'Local Guide'],
    imageUrl: 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=900&q=80',
    active: true
  },
  {
    id: 'pkg-rajasthan',
    title: 'Royal Rajasthan Heritage',
    destination: 'Jaipur & Udaipur',
    category: 'Heritage',
    duration: '4N / 5D',
    mrp: 17500,
    discountPercent: 20,
    description: 'Grand Rajputana forts, Hawa Mahal, Lake Pichola sunset boat rides, and authentic Rajasthani hospitality.',
    itinerary: [
      'Day 1: Arrive in Jaipur, Birla Temple & Chokhi Dhani cultural evening.',
      'Day 2: Amber Fort, Jal Mahal, Hawa Mahal & Jantar Mantar.',
      'Day 3: Drive to Udaipur; evening stroll at Fateh Sagar Lake.',
      'Day 4: City Palace Udaipur, Jagdish Temple & Lake Pichola boat ride.',
      'Day 5: Saheliyon Ki Bari & departure drop.'
    ],
    inclusions: ['4 Nights Heritage Stays', 'Daily Breakfast', 'Private AC Sedan', 'Lake Pichola Boat Ride'],
    imageUrl: 'https://images.unsplash.com/photo-1599661046289-e31897846e41?auto=format&fit=crop&w=900&q=80',
    active: true
  },
  {
    id: 'pkg-goa',
    title: 'Goa Sun & Sand Retreat',
    destination: 'North & South Goa',
    category: 'Beach',
    duration: '3N / 4D',
    mrp: 14500,
    discountPercent: 14,
    description: 'Sun-kissed beaches, Old Goa heritage churches, Mandovi River sunset cruise, and vibrant coastal cafes.',
    itinerary: [
      'Day 1: Airport pickup, check-in to North Goa resort & evening at Candolim Beach.',
      'Day 2: Fort Aguada, Anjuna, Vagator & Baga Beach full-day sightseeing.',
      'Day 3: Old Goa Churches, Miramar Beach & Mandovi sunset cruise.',
      'Day 4: Leisure breakfast & airport drop.'
    ],
    inclusions: ['3 Nights Pool Resort', 'Daily Breakfast', 'Airport Transfers', 'Mandovi Cruise'],
    imageUrl: 'https://images.unsplash.com/photo-1512343879784-a960bf40e7f2?auto=format&fit=crop&w=900&q=80',
    active: true
  }
];

const SEED_CUSTOMERS = [
  { mobile: '9830012345', password: 'uraan123', name: 'Arjun Sen', createdAt: '2026-12-01' }
];

const SEED_RETAILERS = [
  {
    id: 'ret-horizon',
    agency: 'Bengal Horizon Travels',
    name: 'Arjun Sen',
    mobile: '9876543210',
    password: 'retailer123',
    walletBalance: 50000,
    commissionPercent: 10,
    isApproved: true,
    createdAt: '2026-11-12'
  }
];

const SEED_BOOKINGS = [
  {
    id: 'bkg-seed-1',
    bookingCode: 'URN-2026-4821',
    invoiceNumber: 'INV-URN-4821',
    packageId: 'pkg-darjeeling',
    packageTitle: 'Darjeeling Queen of Hills',
    destination: 'Darjeeling, West Bengal',
    duration: '3N / 4D',
    customerName: 'Arjun Sen',
    customerMobile: '9830012345',
    travelDate: '2026-12-28',
    guests: 2,
    baseMrpTotal: 25000,
    discountPercent: 15,
    discountAmount: 3750,
    taxableAmount: 21250,
    cgstAmount: 531,
    sgstAmount: 531,
    gstAmount: 1062,
    totalAmount: 22312,
    paymentMethod: 'UPI (GPay / PhonePe / Paytm)',
    paymentStatus: 'Paid',
    bookingType: 'Customer',
    retailerId: null,
    retailerAgency: null,
    commissionEarned: 0,
    status: 'Confirmed',
    createdAt: '2026-12-19'
  }
];

const SEED_CUSTOM_REQUESTS = [
  {
    id: 'req-seed-1',
    requestId: 'PLN-2026-7312',
    source: 'Customer Request',
    fullName: 'Arjun Sen',
    mobile: '9830012345',
    pickupCity: 'Kolkata / NJP',
    destinations: 'Darjeeling & Kalimpong',
    startDate: '2027-02-10',
    endDate: '2027-02-14',
    durationLabel: '4N / 5D',
    adults: 4,
    children: 1,
    budgetAmount: 42000,
    hotelCategory: '3-Star Standard',
    transport: 'Private SUV / Innova',
    mealPlan: 'Breakfast & Dinner (MAP)',
    details: 'Family trip with parents. Prefer calm heritage hotels with good Kanchenjunga view and comfortable Innova.',
    status: 'Pending',
    customerFeedback: '',
    adminQuote: null,
    adminReply: '',
    customPlan: null,
    bookingCode: null,
    createdAt: '2026-12-19'
  },
  {
    id: 'req-seed-2',
    requestId: 'PLN-2026-8450',
    source: 'Customer Request',
    fullName: 'Arjun Sen',
    mobile: '9830012345',
    pickupCity: 'NJP / Bagdogra',
    destinations: 'Sikkim & Gangtok',
    startDate: '2027-01-18',
    endDate: '2027-01-22',
    durationLabel: '4N / 5D',
    adults: 4,
    children: 0,
    budgetAmount: 50000,
    hotelCategory: '4-Star Deluxe',
    transport: 'Private SUV / Innova',
    mealPlan: 'Breakfast & Dinner (MAP)',
    details: 'Looking for a relaxing winter getaway with Tsomgo Lake snow excursion and clean deluxe rooms.',
    status: 'Plan Sent',
    customerFeedback: '',
    adminQuote: 45360,
    adminReply: 'We have handpicked heated 4-star stays and a dedicated Innova Crysta with permits for Tsomgo Lake & Baba Mandir. Valid for 7 days!',
    bookingCode: null,
    customPlan: {
      planTitle: 'Sikkim & Gangtok Winter Deluxe Retreat',
      destinations: 'Gangtok, Tsomgo Lake & Nathula',
      pickupDrop: 'NJP / Bagdogra Airport',
      startDate: '2027-01-18',
      endDate: '2027-01-22',
      adults: 4,
      children: 0,
      hotelDetails: 'Hotel Denzong Regency (4-Star Deluxe)',
      transportDetails: 'Private Innova Crysta (AC / Hill Permit Included)',
      mealPlan: 'Breakfast & Dinner (MAP)',
      validTill: '2026-12-30',
      advanceNote: '25% advance to lock hotels & vehicle',
      baseCost: 48000,
      discountType: 'percent',
      discountValue: 10,
      gstRate: 5,
      inclusions: [
        '4 Nights Heated 4-Star Deluxe Hotel in Gangtok',
        'Daily Buffet Breakfast & Dinner (MAP)',
        'Private Innova Crysta for All Transfers & Sightseeing',
        'Tsomgo Lake & Baba Mandir Permits',
        'Driver Allowance, Parking & Hill Tolls'
      ],
      exclusions: [
        'Airfare / Train Tickets to NJP / Bagdogra',
        'Nathula Pass Permit Fee (Subject to Army Approval)',
        'Ropeway Tickets & Personal Expenses'
      ],
      itinerary: [
        {
          day: 1,
          title: 'Arrival at NJP / Bagdogra & Gangtok Transfer',
          details: 'Meet our representative and enjoy a scenic drive along the Teesta River to Gangtok. Evening stroll at MG Marg.',
          stay: 'Hotel Denzong Regency',
          meals: 'Dinner'
        },
        {
          day: 2,
          title: 'Tsomgo Lake & Baba Harbhajan Singh Mandir',
          details: 'Full-day excursion to sacred Tsomgo Lake (12,313 ft) and Baba Mandir with snow viewpoints.',
          stay: 'Hotel Denzong Regency',
          meals: 'Breakfast & Dinner'
        },
        {
          day: 3,
          title: 'Gangtok Local Heritage Sightseeing',
          details: 'Enchey Monastery, Banjhakri Waterfalls, Tibetology Institute, Do Drul Chorten & Gangtok Ropeway.',
          stay: 'Hotel Denzong Regency',
          meals: 'Breakfast & Dinner'
        },
        {
          day: 4,
          title: 'Leisure Day & Local Café Hopping',
          details: 'Relaxed morning, optional Rumtek Monastery visit, and shopping at MG Marg.',
          stay: 'Hotel Denzong Regency',
          meals: 'Breakfast & Dinner'
        },
        {
          day: 5,
          title: 'Departure to NJP / Bagdogra',
          details: 'After breakfast, private Innova transfer to NJP station or Bagdogra Airport.',
          stay: 'Departure',
          meals: 'Breakfast'
        }
      ]
    },
    createdAt: '2026-12-19'
  }
];

// ============================================================================
// INLINE SVG ICONS
// ============================================================================
const IconPlane = ({ className = 'w-5 h-5' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M22 2L11 13" />
    <path d="M22 2L15 22L11 13L2 9L22 2Z" />
  </svg>
);

const IconSearch = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="11" cy="11" r="8" />
    <path d="M21 21l-4.3-4.3" />
  </svg>
);

const IconClose = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M18 6L6 18M6 6l12 12" />
  </svg>
);

const IconMapPin = ({ className = 'w-3.5 h-3.5' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
    <circle cx="12" cy="10" r="3" />
  </svg>
);

const IconCheck = ({ className = 'w-6 h-6' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M20 6L9 17l-5-5" />
  </svg>
);

const IconQrMock = () => (
  <svg viewBox="0 0 100 100" className="w-24 h-24 rounded-lg border border-slate-200 bg-white p-1 shrink-0">
    <rect x="6" y="6" width="26" height="26" fill="none" stroke="#0f4c5c" strokeWidth="5" />
    <rect x="14" y="14" width="10" height="10" fill="#0f4c5c" />
    <rect x="68" y="6" width="26" height="26" fill="none" stroke="#0f4c5c" strokeWidth="5" />
    <rect x="76" y="14" width="10" height="10" fill="#0f4c5c" />
    <rect x="6" y="68" width="26" height="26" fill="none" stroke="#0f4c5c" strokeWidth="5" />
    <rect x="14" y="76" width="10" height="10" fill="#0f4c5c" />
    <rect x="42" y="10" width="6" height="6" fill="#e36414" />
    <rect x="52" y="18" width="6" height="14" fill="#0f4c5c" />
    <rect x="42" y="42" width="16" height="16" fill="#e36414" />
    <rect x="66" y="44" width="8" height="8" fill="#0f4c5c" />
    <rect x="80" y="48" width="10" height="6" fill="#0f4c5c" />
    <rect x="44" y="68" width="8" height="16" fill="#0f4c5c" />
    <rect x="62" y="66" width="12" height="8" fill="#0f4c5c" />
    <rect x="78" y="78" width="12" height="12" fill="#e36414" />
  </svg>
);

function StatusBadge({ status }) {
  const styles = {
    Confirmed: 'bg-emerald-100 text-emerald-800',
    Paid: 'bg-emerald-100 text-emerald-800',
    'Plan Sent': 'bg-blue-100 text-blue-800',
    'Quote Sent': 'bg-blue-100 text-blue-800',
    'Revision Requested': 'bg-amber-100 text-amber-900 border border-amber-300',
    Reviewed: 'bg-indigo-100 text-indigo-800',
    Pending: 'bg-amber-100 text-amber-800',
    Cancelled: 'bg-red-100 text-red-700',
    Closed: 'bg-slate-200 text-slate-700'
  };
  return (
    <span className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold ${styles[status] || 'bg-amber-100 text-amber-800'}`}>
      {status || 'Pending'}
    </span>
  );
}

// ============================================================================
// MAIN APPLICATION
// ============================================================================
const DEFAULT_SITE_SETTINGS = {
  brandName: "URAAN",
  tagline: "TOURS & TRAVELS",
  logoUrl: "",
  aboutTitle: "About URAAN Tours & Travels",
  aboutDescription: "We craft memorable, budget-friendly, and customized travel experiences across India.",
  notes: "100% transparent pricing. 24/7 WhatsApp support during your trip.",
  founderName: "Partha Pratim Maiti",
  founderRole: "Founder & Managing Director",
  founderBio: "Passionate traveler dedicated to making every journey safe, comfortable, and unforgettable.",
  founderPhoto: ""
};

// 1. Admin Portal -> Brand, About Us & Founder Editor Tab
function AdminBrandAboutTab({ settings, onSave }) {
  const [form, setForm] = React.useState(settings);
  const [savedMsg, setSavedMsg] = React.useState("");

  const handleImageUpload = (e, field) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1.5 * 1024 * 1024) {
      alert("Please choose an image smaller than 1.5MB.");
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => {
      setForm((prev) => ({ ...prev, [field]: reader.result }));
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    onSave(form);
    setSavedMsg("All changes saved successfully!");
    setTimeout(() => setSavedMsg(""), 3000);
  };

  return (
    <form onSubmit={handleSubmit} className="bg-white p-6 rounded-xl shadow-sm border space-y-6">
      <div className="flex justify-between items-center border-b pb-3">
        <h3 className="text-lg font-bold text-slate-800">Brand Logo, About Us & Founder Settings</h3>
        {savedMsg && <span className="text-sm font-medium text-emerald-600 bg-emerald-50 px-3 py-1 rounded-full">{savedMsg}</span>}
      </div>

      {/* Brand Logo Section */}
      <div className="grid md:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Brand Name</label>
          <input
            type="text"
            value={form.brandName}
            onChange={(e) => setForm({ ...form, brandName: e.target.value })}
            className="w-full border rounded-lg px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Tagline</label>
          <input
            type="text"
            value={form.tagline}
            onChange={(e) => setForm({ ...form, tagline: e.target.value })}
            className="w-full border rounded-lg px-3 py-2 text-sm"
          />
        </div>
        <div className="md:col-span-2">
          <label className="block text-sm font-medium text-slate-700 mb-1">Brand Logo (Upload Image)</label>
          <div className="flex items-center gap-4">
            {form.logoUrl ? (
              <img src={form.logoUrl} alt="Logo" className="h-14 w-14 object-contain border rounded-lg p-1 bg-slate-50" />
            ) : (
              <div className="h-14 w-14 rounded-lg bg-slate-100 flex items-center justify-center text-xs text-slate-400">No Logo</div>
            )}
            <input type="file" accept="image/*" onChange={(e) => handleImageUpload(e, "logoUrl")} className="text-sm" />
            {form.logoUrl && (
              <button type="button" onClick={() => setForm({ ...form, logoUrl: "" })} className="text-xs text-red-600 underline">
                Remove
              </button>
            )}
          </div>
        </div>
      </div>

      {/* About Us & Notes Section */}
      <div className="space-y-3 border-t pt-4">
        <h4 className="font-semibold text-slate-800">About Us & Important Notes</h4>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">About Us Heading</label>
          <input
            type="text"
            value={form.aboutTitle}
            onChange={(e) => setForm({ ...form, aboutTitle: e.target.value })}
            className="w-full border rounded-lg px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">About Us Description</label>
          <textarea
            rows={3}
            value={form.aboutDescription}
            onChange={(e) => setForm({ ...form, aboutDescription: e.target.value })}
            className="w-full border rounded-lg px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Notes / Highlights</label>
          <textarea
            rows={2}
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            className="w-full border rounded-lg px-3 py-2 text-sm"
          />
        </div>
      </div>

      {/* Founder Details Section */}
      <div className="space-y-3 border-t pt-4">
        <h4 className="font-semibold text-slate-800">Founder Details</h4>
        <div className="grid md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Founder Name</label>
            <input
              type="text"
              value={form.founderName}
              onChange={(e) => setForm({ ...form, founderName: e.target.value })}
              className="w-full border rounded-lg px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Designation / Role</label>
            <input
              type="text"
              value={form.founderRole}
              onChange={(e) => setForm({ ...form, founderRole: e.target.value })}
              className="w-full border rounded-lg px-3 py-2 text-sm"
            />
          </div>
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Founder Bio / Message</label>
          <textarea
            rows={2}
            value={form.founderBio}
            onChange={(e) => setForm({ ...form, founderBio: e.target.value })}
            className="w-full border rounded-lg px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Founder Photo</label>
          <div className="flex items-center gap-4">
            {form.founderPhoto ? (
              <img src={form.founderPhoto} alt="Founder" className="h-16 w-16 rounded-full object-cover border" />
            ) : (
              <div className="h-16 w-16 rounded-full bg-slate-100 flex items-center justify-center text-xs text-slate-400">No Photo</div>
            )}
            <input type="file" accept="image/*" onChange={(e) => handleImageUpload(e, "founderPhoto")} className="text-sm" />
            {form.founderPhoto && (
              <button type="button" onClick={() => setForm({ ...form, founderPhoto: "" })} className="text-xs text-red-600 underline">
                Remove
              </button>
            )}
          </div>
        </div>
      </div>

      <button type="submit" className="bg-slate-900 text-white px-5 py-2.5 rounded-lg text-sm font-medium hover:bg-slate-800">
        Save All Settings
      </button>
    </form>
  );
}

// 2. Public About Us & Founder Page
function AboutUsView({ settings }) {
  return (
    <div className="max-w-4xl mx-auto p-6 space-y-6">
      <div className="bg-white p-6 rounded-2xl shadow-sm border space-y-3">
        <h2 className="text-2xl font-bold text-slate-900">{settings.aboutTitle}</h2>
        <p className="text-slate-600 whitespace-pre-line leading-relaxed">{settings.aboutDescription}</p>
        {settings.notes && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm text-amber-900">
            <strong className="block mb-1">Important Notes:</strong>
            <p className="whitespace-pre-line">{settings.notes}</p>
          </div>
        )}
      </div>

      <div className="bg-white p-6 rounded-2xl shadow-sm border flex flex-col sm:flex-row items-center gap-6">
        {settings.founderPhoto ? (
          <img src={settings.founderPhoto} alt={settings.founderName} className="w-28 h-28 rounded-full object-cover border-4 border-slate-100 shadow-sm" />
        ) : (
          <div className="w-28 h-28 rounded-full bg-slate-200 flex items-center justify-center text-slate-500 font-bold text-xl">
            {settings.founderName?.charAt(0) || "F"}
          </div>
        )}
        <div className="text-center sm:text-left">
          <h3 className="text-xl font-bold text-slate-900">{settings.founderName}</h3>
          <p className="text-sm font-medium text-indigo-600 mb-2">{settings.founderRole}</p>
          <p className="text-slate-600 text-sm whitespace-pre-line">{settings.founderBio}</p>
        </div>
      </div>
    </div>
  );
}
export default function App() {
  const [activePortal, setActivePortal] = useState('customer');
 const [siteSettings, setSiteSettings] = React.useState(() => {
  try {
    const saved = localStorage.getItem("uraan_site_settings");
    return saved ? { ...DEFAULT_SITE_SETTINGS, ...JSON.parse(saved) } : DEFAULT_SITE_SETTINGS;
  } catch {
    return DEFAULT_SITE_SETTINGS;
  }
});

const handleSaveSiteSettings = (newSettings) => {
  setSiteSettings(newSettings);
  localStorage.setItem("uraan_site_settings", JSON.stringify(newSettings));
};
  const [packages, setPackages] = useState(() => loadStore(KEYS.PACKAGES, SEED_PACKAGES));
  const [bookings, setBookings] = useState(() => loadStore(KEYS.BOOKINGS, SEED_BOOKINGS));
  const [customers, setCustomers] = useState(() => loadStore(KEYS.CUSTOMERS, SEED_CUSTOMERS));
  const [retailers, setRetailers] = useState(() => loadStore(KEYS.RETAILERS, SEED_RETAILERS));
  const [customRequests, setCustomRequests] = useState(() => loadStore(KEYS.CUSTOM_REQUESTS, SEED_CUSTOM_REQUESTS));
  const [fbConfig, setFbConfig] = useState(() => ({ ...DEFAULT_FB_CONFIG, ...loadStore(KEYS.FIREBASE_CONFIG, {}) }));

  const [customerSession, setCustomerSession] = useState(() => loadString(KEYS.CUSTOMER_SESSION, ''));
  const [retailerSession, setRetailerSession] = useState(() => loadString(KEYS.RETAILER_SESSION, ''));
  const [adminSession, setAdminSession] = useState(() => loadString(KEYS.ADMIN_SESSION, '') === 'true');

  const [syncLog, setSyncLog] = useState([]);
  const [isSyncing, setIsSyncing] = useState(false);

  const [toasts, setToasts] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchTerm, setSearchTerm] = useState('');

  const [selectedPackage, setSelectedPackage] = useState(null);
  const [showCustomerAuth, setShowCustomerAuth] = useState(false);
  const [showCustomRequestModal, setShowCustomRequestModal] = useState(false);
  const [showBookingsDrawer, setShowBookingsDrawer] = useState(false);
  const [drawerTab, setDrawerTab] = useState('bookings');
  const [viewingProposalReq, setViewingProposalReq] = useState(null);
  const [payingProposalReq, setPayingProposalReq] = useState(null);
  const [invoiceBooking, setInvoiceBooking] = useState(null);

  const fbRef = useRef(fbConfig);
  fbRef.current = fbConfig;

  useEffect(() => saveStore(KEYS.PACKAGES, packages), [packages]);
  useEffect(() => saveStore(KEYS.BOOKINGS, bookings), [bookings]);
  useEffect(() => saveStore(KEYS.CUSTOMERS, customers), [customers]);
  useEffect(() => saveStore(KEYS.RETAILERS, retailers), [retailers]);
  useEffect(() => saveStore(KEYS.CUSTOM_REQUESTS, customRequests), [customRequests]);
  useEffect(() => saveStore(KEYS.FIREBASE_CONFIG, fbConfig), [fbConfig]);
  useEffect(() => saveString(KEYS.CUSTOMER_SESSION, customerSession), [customerSession]);
  useEffect(() => saveString(KEYS.RETAILER_SESSION, retailerSession), [retailerSession]);
  useEffect(() => saveString(KEYS.ADMIN_SESSION, adminSession ? 'true' : ''), [adminSession]);

  const showToast = (msg, type = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, msg, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  };

  const addSyncLog = (msg, type = 'info') => {
    const time = new Date().toLocaleTimeString('en-IN', { hour12: true });
    setSyncLog((prev) => [{ id: Date.now() + Math.random(), time, msg, type }, ...prev].slice(0, 8));
  };

  const syncDocAsync = (collectionKey, docId, dataObj) => {
    const cfg = fbRef.current;
    if (!cfg.connected || !cfg.autoSync || !cfg.apiKey || !cfg.projectId) return;
    firestoreUpsertDoc(cfg, FS_COLLECTIONS[collectionKey], docId, dataObj)
      .then(() => {
        setFbConfig((prev) => ({ ...prev, lastSyncedAt: new Date().toISOString() }));
        addSyncLog(`Synced ${collectionKey} (${docId})`, 'success');
      })
      .catch((err) => {
        addSyncLog(`Sync failed: ${err.message}`, 'error');
      });
  };

  const deleteDocAsync = (collectionKey, docId) => {
    const cfg = fbRef.current;
    if (!cfg.connected || !cfg.autoSync || !cfg.apiKey || !cfg.projectId) return;
    firestoreDeleteDoc(cfg, FS_COLLECTIONS[collectionKey], docId)
      .then(() => {
        setFbConfig((prev) => ({ ...prev, lastSyncedAt: new Date().toISOString() }));
        addSyncLog(`Deleted ${collectionKey} (${docId})`, 'info');
      })
      .catch((err) => {
        addSyncLog(`Delete sync failed: ${err.message}`, 'error');
      });
  };

  const pullAllFromCloud = async (cfgOverride = null, silent = false) => {
    const cfg = cfgOverride || fbRef.current;
    if (!cfg.apiKey || !cfg.projectId) return;
    if (!silent) setIsSyncing(true);
    try {
      const [cPkgs, cCust, cBkg, cRet, cReq] = await Promise.all([
        firestoreFetchCollection(cfg, FS_COLLECTIONS.packages),
        firestoreFetchCollection(cfg, FS_COLLECTIONS.customers),
        firestoreFetchCollection(cfg, FS_COLLECTIONS.bookings),
        firestoreFetchCollection(cfg, FS_COLLECTIONS.retailers),
        firestoreFetchCollection(cfg, FS_COLLECTIONS.customRequests)
      ]);
      const totalDocs = cPkgs.length + cCust.length + cBkg.length + cRet.length + cReq.length;
      if (totalDocs === 0) {
        if (!silent) {
          addSyncLog('Cloud Firestore is empty. Local data kept safe.', 'info');
          showToast('Cloud is empty. Local data was NOT overwritten.', 'info');
        }
        return;
      }
      if (cPkgs.length) setPackages(cPkgs);
      if (cCust.length) setCustomers(cCust);
      if (cBkg.length) setBookings(cBkg);
      if (cRet.length) setRetailers(cRet);
      if (cReq.length) setCustomRequests(cReq);
      setFbConfig((prev) => ({ ...prev, lastSyncedAt: new Date().toISOString() }));
      addSyncLog(`Pulled ${totalDocs} records from Firestore`, 'success');
      if (!silent) showToast(`Pulled ${totalDocs} records from Firestore!`, 'success');
    } catch (err) {
      addSyncLog(`Pull failed: ${err.message}`, 'error');
      if (!silent) showToast(err.message, 'error');
    } finally {
      if (!silent) setIsSyncing(false);
    }
  };

  const pushAllToCloud = async (cfgOverride = null) => {
    const cfg = cfgOverride || fbRef.current;
    if (!cfg.apiKey || !cfg.projectId) {
      showToast('Configure API Key & Project ID first.', 'error');
      return;
    }
    setIsSyncing(true);
    try {
      const jobs = [
        { key: 'packages', list: packages, idFn: (x) => x.id },
        { key: 'customers', list: customers, idFn: (x) => x.mobile },
        { key: 'bookings', list: bookings, idFn: (x) => x.id },
        { key: 'retailers', list: retailers, idFn: (x) => x.id },
        { key: 'customRequests', list: customRequests, idFn: (x) => x.id }
      ];
      let total = 0;
      for (const job of jobs) {
        const colName = FS_COLLECTIONS[job.key];
        for (const item of job.list || []) {
          await firestoreUpsertDoc(cfg, colName, job.idFn(item), item);
          total += 1;
        }
        addSyncLog(`Pushed ${(job.list || []).length} ${job.key}`, 'success');
      }
      setFbConfig((prev) => ({ ...prev, lastSyncedAt: new Date().toISOString() }));
      showToast(`Pushed all ${total} records to Firestore!`, 'success');
    } catch (err) {
      addSyncLog(`Push failed: ${err.message}`, 'error');
      showToast(err.message, 'error');
    } finally {
      setIsSyncing(false);
    }
  };

  // Optional quiet polling when connected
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
    return activePackages.filter((pkg) => {
      const matchCat = selectedCategory === 'All' || pkg.category === selectedCategory;
      const matchQ =
        !q ||
        (pkg.title || '').toLowerCase().includes(q) ||
        (pkg.destination || '').toLowerCase().includes(q) ||
        (pkg.category || '').toLowerCase().includes(q);
      return matchCat && matchQ;
    });
  }, [activePackages, selectedCategory, searchTerm]);

  const customerBookings = useMemo(() => {
    if (!customerSession) return [];
    return (bookings || []).filter((b) => b.customerMobile === customerSession);
  }, [bookings, customerSession]);

  const customerPlans = useMemo(() => {
    if (!customerSession) return [];
    return (customRequests || []).filter((r) => r.mobile === customerSession);
  }, [customRequests, customerSession]);

  const myBadgeCount = customerBookings.length + customerPlans.length;

  const handleSaveBooking = (data) => {
    const code = generateBookingCode();
    const record = {
      id: 'bkg-' + Date.now(),
      bookingCode: code,
      invoiceNumber: generateInvoiceNo(code),
      createdAt: getTodayDate(),
      ...data
    };
    setBookings((prev) => [record, ...(prev || [])]);
    syncDocAsync('bookings', record.id, record);
    showToast(`Booking ${code} confirmed!`, 'success');
    return record;
  };

  const handleCancelBooking = (id) => {
    setBookings((prev) =>
      (prev || []).map((b) => {
        if (b.id === id) {
          const updated = { ...b, status: 'Cancelled' };
          syncDocAsync('bookings', updated.id, updated);
          return updated;
        }
        return b;
      })
    );
    showToast('Booking cancelled', 'info');
  };

  const handleSubmitCustomerRequest = (payload) => {
    const reqId = generateRequestId();
    const record = {
      id: 'req-' + Date.now(),
      requestId: reqId,
      source: 'Customer Request',
      ...payload,
      status: 'Pending',
      customerFeedback: '',
      adminQuote: null,
      adminReply: '',
      customPlan: null,
      bookingCode: null,
      createdAt: getTodayDate()
    };
    setCustomRequests((prev) => [record, ...(prev || [])]);
    syncDocAsync('customRequests', record.id, record);
    showToast(`Custom Tour Request ${reqId} submitted!`, 'success');
    return record;
  };

  const handleRequestRevision = (reqId, feedbackText) => {
    setCustomRequests((prev) =>
      (prev || []).map((r) => {
        if (r.id === reqId) {
          const updated = { ...r, status: 'Revision Requested', customerFeedback: feedbackText };
          syncDocAsync('customRequests', updated.id, updated);
          return updated;
        }
        return r;
      })
    );
    setViewingProposalReq((prev) =>
      prev && prev.id === reqId ? { ...prev, status: 'Revision Requested', customerFeedback: feedbackText } : prev
    );
    showToast('Change request sent to URAAN Admin!', 'success');
  };

  const handleAcceptProposalPayment = (req, paymentMethod) => {
    const plan = req.customPlan;
    if (!plan) return null;
    const pricing = calcPlanPricing(plan.baseCost, plan.discountType, plan.discountValue, plan.gstRate);
    const dn = calcDaysNights(plan.startDate || req.startDate, plan.endDate || req.endDate);
    const guestsCount = (Number(plan.adults || req.adults) || 1) + (Number(plan.children || req.children) || 0);

    const record = handleSaveBooking({
      packageId: req.requestId,
      packageTitle: `${plan.planTitle || req.destinations} (Custom Plan)`,
      destination: plan.destinations || req.destinations,
      duration: dn ? dn.label : req.durationLabel || 'Custom',
      customerName: req.fullName,
      customerMobile: req.mobile,
      travelDate: plan.startDate || req.startDate,
      guests: guestsCount,
      baseMrpTotal: pricing.baseCost,
      discountPercent: pricing.discountType === 'percent' ? pricing.discountValue : 0,
      discountAmount: pricing.discountAmount,
      taxableAmount: pricing.taxableValue,
      cgstAmount: pricing.cgstAmount,
      sgstAmount: pricing.sgstAmount,
      gstAmount: pricing.gstAmount,
      totalAmount: pricing.grandTotal,
      paymentMethod,
      paymentStatus: paymentMethod === 'Pay at Office / Cash' ? 'Pending' : 'Paid',
      bookingType: 'Custom Plan',
      retailerId: null,
      retailerAgency: null,
      commissionEarned: 0,
      status: paymentMethod === 'Pay at Office / Cash' ? 'Pending' : 'Confirmed'
    });

    setCustomRequests((prev) =>
      (prev || []).map((r) => {
        if (r.id === req.id) {
          const updated = { ...r, status: 'Confirmed', bookingCode: record.bookingCode };
          syncDocAsync('customRequests', updated.id, updated);
          return updated;
        }
        return r;
      })
    );
    setPayingProposalReq(null);
    setViewingProposalReq(null);
    setInvoiceBooking(record);
    return record;
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#fffaf3] text-[#0f4c5c] font-sans">
      {/* TOASTS */}
      <div className="fixed top-20 right-4 z-[95] flex flex-col gap-2 max-w-xs w-full pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto px-4 py-3 rounded-xl shadow-lg text-xs font-semibold text-white border-l-4 ${
              t.type === 'error'
                ? 'bg-red-700 border-red-300'
                : t.type === 'info'
                ? 'bg-[#0f4c5c] border-[#fb8b24]'
                : 'bg-[#0f4c5c] border-emerald-400'
            }`}
          >
            {t.msg}
          </div>
        ))}
      </div>

      {/* TOP NAVBAR */}
      <nav className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-[#e8e2d9] shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-3">
          {/* Logo + DB Status Pill */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setActivePortal('customer')}
              className="flex items-center gap-2.5 text-left"
            >
              <div className="w-10 h-10 rounded-xl bg-[#0f4c5c] text-[#fb8b24] flex items-center justify-center shadow">
                <IconPlane className="w-5 h-5" />
              </div>
              <div>
                <span className="block text-xl font-extrabold tracking-tight text-[#0f4c5c] leading-none">URAAN</span>
                <span className="block text-[10px] font-bold uppercase tracking-[0.2em] text-[#e36414] mt-0.5">
                  Tours &amp; Travels
                </span>
              </div>
            </button>
            <button
              type="button"
              onClick={() => setActivePortal('admin')}
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                fbConfig.connected
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-slate-100 border-slate-200 text-slate-600'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${fbConfig.connected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
              <span>{fbConfig.connected ? 'Cloud Live' : 'Local Mode'}</span>
            </button>
          </div>

          {/* Portal Switcher */}
          <div className="flex items-center bg-[#fffaf3] border border-[#e8e2d9] rounded-xl p-1 gap-1">
            {[
              { id: 'customer', label: 'Customer Site' },
              { id: 'about', label: 'About Us' },
              { id: 'retailer', label: 'Retailer Portal' },
              { id: 'admin', label: 'Admin Portal' }
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActivePortal(item.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  activePortal === item.id
                    ? 'bg-[#0f4c5c] text-white shadow-sm'
                    : 'text-[#0f4c5c]/75 hover:text-[#e36414]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Customer Actions */}
          {activePortal === 'customer' && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCustomRequestModal(true)}
                className="px-3.5 py-2 rounded-xl bg-[#fff3e8] border border-[#e36414]/40 text-[#e36414] hover:bg-[#e36414] hover:text-white text-xs font-bold transition-colors"
              >
                Custom Tour Plan
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!customerSession) {
                    setShowCustomerAuth(true);
                    return;
                  }
                  setDrawerTab('bookings');
                  setShowBookingsDrawer(true);
                }}
                className="px-3.5 py-2 rounded-xl bg-[#0f4c5c] text-white hover:bg-[#e36414] text-xs font-bold transition-colors inline-flex items-center gap-1.5"
              >
                <span>My Bookings</span>
                {myBadgeCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#fb8b24] text-white text-[10px] font-extrabold">
                    {myBadgeCount}
                  </span>
                )}
              </button>
              {customerSession ? (
                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-900">
                  <span>+91 {customerSession}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerSession('');
                      showToast('Logged out', 'info');
                    }}
                    className="ml-1 text-red-600 hover:underline font-extrabold"
                  >
                    Logout
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowCustomerAuth(true)}
                  className="px-3.5 py-2 rounded-xl border border-[#0f4c5c]/20 bg-white text-[#0f4c5c] hover:border-[#e36414] text-xs font-bold transition-colors"
                >
                  Customer Login
                </button>
              )}
            </div>
          )}
        </div>
      </nav>

      {/* MAIN PORTAL CONTENT */}
      <main className="flex-1">
        {activePortal === 'customer' && (
          <CustomerSiteView
            packages={filteredPackages}
            selectedCategory={selectedCategory}
            setSelectedCategory={setSelectedCategory}
            searchTerm={searchTerm}
            setSearchTerm={setSearchTerm}
            onSelectPackage={(pkg) => {
              if (!customerSession) {
                showToast('Please login with your mobile number to book.', 'info');
                setShowCustomerAuth(true);
                return;
              }
              setSelectedPackage(pkg);
            }}
            onOpenCustomRequest={() => setShowCustomRequestModal(true)}
          />
        )}

        {activePortal === 'retailer' && (
          <RetailerPortalView
            retailers={retailers}
            setRetailers={setRetailers}
            retailerSession={retailerSession}
            setRetailerSession={setRetailerSession}
            packages={packages}
            bookings={bookings}
            onSaveBooking={handleSaveBooking}
            onSyncDoc={syncDocAsync}
            onOpenInvoice={setInvoiceBooking}
            showToast={showToast}
          />
        )}

        {activePortal === 'admin' && (
          <AdminPortalView
          siteSettings={siteSettings}
onSaveSiteSettings={handleSaveSiteSettings}
            isAdminLoggedIn={adminSession}
            setIsAdminLoggedIn={setAdminSession}
            packages={packages}
            setPackages={setPackages}
            retailers={retailers}
            setRetailers={setRetailers}
            bookings={bookings}
            setBookings={setBookings}
            customRequests={customRequests}
            setCustomRequests={setCustomRequests}
            customers={customers}
            setCustomers={setCustomers}
            fbConfig={fbConfig}
            setFbConfig={setFbConfig}
            syncLog={syncLog}
            addSyncLog={addSyncLog}
            isSyncing={isSyncing}
            onPushAll={pushAllToCloud}
            onPullAll={pullAllFromCloud}
            onSyncDoc={syncDocAsync}
            onDeleteDoc={deleteDocAsync}
            onOpenInvoice={setInvoiceBooking}
            showToast={showToast}
          />
        )}
      </main>

      {/* FOOTER */}
      <footer className="bg-[#0f4c5c] text-white/85 py-8 mt-14">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#e36414] text-white flex items-center justify-center">
              <IconPlane className="w-4 h-4" />
            </div>
            <div>
              <span className="font-extrabold text-white text-sm tracking-wide">URAAN Tours &amp; Travels</span>
              <span className="block text-[10px] text-white/65">Explore Incredible India • Park Street, Kolkata</span>
            </div>
          </div>
          <p className="text-white/65">© 2026 URAAN Tours &amp; Travels India. Support: +91 98300 12345 • hello@uraantravels.in</p>
        </div>
      </footer>

      {/* MODALS & DRAWERS */}
      {showCustomerAuth && (
        <CustomerAuthModal
          customers={customers}
          setCustomers={setCustomers}
          onClose={() => setShowCustomerAuth(false)}
          onSuccess={(mobile) => {
            setCustomerSession(mobile);
            setShowCustomerAuth(false);
            showToast(`Welcome! Logged in as +91 ${mobile}`, 'success');
          }}
          onSyncDoc={syncDocAsync}
          showToast={showToast}
        />
      )}

      {selectedPackage && (
        <PackageBookingModal
          pkg={selectedPackage}
          customerMobile={customerSession}
          onClose={() => setSelectedPackage(null)}
          onConfirmBooking={handleSaveBooking}
          onOpenInvoice={(bkg) => {
            setSelectedPackage(null);
            setInvoiceBooking(bkg);
          }}
        />
      )}

      {showCustomRequestModal && (
        <CustomTourRequestModal
          customerMobile={customerSession}
          onClose={() => setShowCustomRequestModal(false)}
          onSubmit={handleSubmitCustomerRequest}
          onViewMyPlans={() => {
            setShowCustomRequestModal(false);
            setDrawerTab('plans');
            setShowBookingsDrawer(true);
          }}
        />
      )}

      {showBookingsDrawer && (
        <MyBookingsDrawer
          bookings={customerBookings}
          customRequests={customerPlans}
          activeTab={drawerTab}
          setActiveTab={setDrawerTab}
          customerMobile={customerSession}
          onClose={() => setShowBookingsDrawer(false)}
          onCancel={handleCancelBooking}
          onOpenInvoice={setInvoiceBooking}
          onViewProposal={(req) => setViewingProposalReq(req)}
          onPrintProposal={(req) => {
            const ok = printCustomPlanPdf(req);
            if (!ok) showToast('Popup blocked. Please allow popups.', 'error');
          }}
          onOpenCustomRequest={() => {
            setShowBookingsDrawer(false);
            setShowCustomRequestModal(true);
          }}
          onLogout={() => {
            setCustomerSession('');
            setShowBookingsDrawer(false);
            showToast('Logged out', 'info');
          }}
        />
      )}

      {viewingProposalReq && (
        <CustomerProposalModal
          req={viewingProposalReq}
          onClose={() => setViewingProposalReq(null)}
          onPrintPdf={(req) => {
            const ok = printCustomPlanPdf(req);
            if (!ok) showToast('Popup blocked. Please allow popups.', 'error');
          }}
          onRequestChanges={handleRequestRevision}
          onAcceptAndBook={(req) => setPayingProposalReq(req)}
        />
      )}

      {payingProposalReq && (
        <ProposalPaymentModal
          req={payingProposalReq}
          onClose={() => setPayingProposalReq(null)}
          onConfirmPay={handleAcceptProposalPayment}
        />
      )}

      {invoiceBooking && (
        <InvoiceModal
          booking={invoiceBooking}
          onClose={() => setInvoiceBooking(null)}
          showToast={showToast}
        />
      )}
    </div>
  );
}

// ============================================================================
// PORTAL 1: PUBLIC CUSTOMER WEBSITE
// ============================================================================
function CustomerSiteView({
  packages,
  selectedCategory,
  setSelectedCategory,
  searchTerm,
  setSearchTerm,
  onSelectPackage,
  onOpenCustomRequest
}) {
  const categories = ['All', 'Hills', 'Beach', 'Heritage', 'Spiritual'];

  return (
    <div>
      {/* HERO HEADER (strictly closed with </header>) */}
      <header className="relative bg-gradient-to-br from-[#0f4c5c] via-[#135c6f] to-[#0a333e] text-white overflow-hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20 text-center">
          <span className="inline-block px-4 py-1.5 rounded-full bg-white/10 border border-white/20 text-[11px] font-bold uppercase tracking-widest text-[#fb8b24] mb-4">
            Handcrafted Journeys Across India
          </span>
          <h1 className="text-3xl sm:text-5xl font-extrabold leading-tight max-w-3xl mx-auto">
            Explore Incredible India with <span className="text-[#fb8b24]">URAAN</span>
          </h1>
          <p className="text-sm sm:text-base text-white/80 max-w-2xl mx-auto mt-3">
            Transparent INR pricing, instant PDF Tax Invoices, handpicked stays, and dedicated support across every destination.
          </p>

          {/* Search Bar & CTA */}
          <div className="mt-8 max-w-3xl mx-auto flex flex-col sm:flex-row gap-3">
            <div className="flex-1 flex items-center bg-white rounded-2xl px-4 py-3 shadow-xl text-[#0f4c5c]">
              <IconSearch className="w-5 h-5 text-[#e36414] shrink-0" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search Darjeeling, Goa, Rajasthan, Shimla..."
                className="w-full pl-3 bg-transparent text-sm font-medium focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={onOpenCustomRequest}
              className="px-6 py-3.5 rounded-2xl bg-[#e36414] hover:bg-[#fb8b24] text-white font-extrabold text-sm shadow-xl transition-colors shrink-0"
            >
              Plan Your Own Tour
            </button>
          </div>
        </div>
      </header>

      {/* PACKAGES GRID SECTION */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <span className="text-xs font-bold uppercase tracking-widest text-[#e36414]">Featured Tours</span>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0f4c5c] mt-1">
              Curated Indian Tour Packages
            </h2>
          </div>
          <div className="flex flex-wrap gap-2">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all ${
                  selectedCategory === cat
                    ? 'bg-[#0f4c5c] text-white shadow-sm'
                    : 'bg-white text-[#0f4c5c]/80 border border-[#e8e2d9] hover:border-[#e36414]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {packages.length === 0 ? (
          <div className="bg-white rounded-2xl border border-[#e8e2d9] p-12 text-center">
            <p className="text-lg font-bold text-[#0f4c5c]">No matching packages found</p>
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setSelectedCategory('All');
              }}
              className="mt-4 px-5 py-2 rounded-xl bg-[#e36414] text-white text-xs font-bold"
            >
              Show All Packages
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {packages.map((pkg) => {
              const pr = calcDiscountedPrice(pkg.mrp, pkg.discountPercent);
              return (
                <article
                  key={pkg.id}
                  className="bg-white rounded-2xl border border-[#e8e2d9] shadow-sm hover:shadow-lg transition-all overflow-hidden flex flex-col"
                >
                  <div className="relative h-52 bg-gradient-to-br from-[#0f4c5c] to-[#e36414] overflow-hidden">
                    {pkg.imageUrl && (
                      <img
                        src={pkg.imageUrl}
                        alt={pkg.title}
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                        }}
                        className="w-full h-full object-cover"
                      />
                    )}
                    <div className="absolute top-3 left-3 flex gap-1.5">
                      <span className="px-2.5 py-1 rounded-full bg-[#0f4c5c]/90 text-white text-[11px] font-bold">
                        {pkg.duration}
                      </span>
                      <span className="px-2.5 py-1 rounded-full bg-white/95 text-[#0f4c5c] text-[11px] font-bold">
                        {pkg.category}
                      </span>
                    </div>
                    {pr.discountPercent > 0 && (
                      <span className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-[#e36414] text-white text-[11px] font-extrabold shadow">
                        {pr.discountPercent}% OFF
                      </span>
                    )}
                  </div>
                  <div className="p-5 flex-1 flex flex-col justify-between">
                    <div>
                      <p className="text-[11px] font-bold uppercase text-[#e36414] flex items-center gap-1">
                        <IconMapPin /> <span>{pkg.destination}</span>
                      </p>
                      <h3 className="text-lg font-extrabold text-[#0f4c5c] mt-1">{pkg.title}</h3>
                      <p className="text-xs text-[#0f4c5c]/70 mt-2">{pkg.description}</p>
                    </div>
                    <div className="mt-5 pt-4 border-t border-[#e8e2d9] flex items-end justify-between gap-2">
                      <div>
                        {pr.discountPercent > 0 && (
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-[#0f4c5c]/50 line-through">{formatINR(pr.mrp)}</span>
                            <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded">
                              Save {formatINR(pr.savingsPerGuest)}
                            </span>
                          </div>
                        )}
                        <p className="text-xl font-extrabold text-[#0f4c5c]">
                          {formatINR(pr.finalPrice)}
                          <span className="text-[11px] font-medium text-[#0f4c5c]/60"> / guest</span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onSelectPackage(pkg)}
                        className="px-4 py-2.5 rounded-xl bg-[#0f4c5c] hover:bg-[#e36414] text-white text-xs font-bold transition-colors shrink-0"
                      >
                        View Itinerary &amp; Book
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
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-6">
        <div className="rounded-3xl bg-gradient-to-r from-[#0f4c5c] via-[#135c6f] to-[#e36414] p-7 sm:p-10 text-white shadow-xl flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
          <div className="max-w-2xl">
            <span className="inline-block px-3 py-1 rounded-full bg-white/15 border border-white/25 text-[11px] font-bold uppercase tracking-wider mb-3">
              No Advance Payment Required
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold">Plan Your Own Tour</h2>
            <p className="text-sm text-white/85 mt-2 leading-relaxed">
              Design your dream trip anywhere in India! Choose your own dates, pickup city, hotels, vehicle, and meal plan. URAAN Admin will send you a full day-by-day customised itinerary &amp; PDF quotation right in your account.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenCustomRequest}
            className="px-6 py-3.5 rounded-2xl bg-white text-[#0f4c5c] hover:bg-[#fb8b24] hover:text-white font-extrabold text-sm shadow-lg transition-all shrink-0"
          >
            ✦ Send Custom Tour Plan
          </button>
        </div>
      </section>
    </div>
  );
}

// ============================================================================
// CUSTOMER LOGIN & REGISTER MODAL (MOBILE + PASSWORD ONLY)
// ============================================================================
function CustomerAuthModal({ customers, setCustomers, onClose, onSuccess, onSyncDoc, showToast }) {
  const [mode, setMode] = useState('login');
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');

  const handleSubmit = (e) => {
    e.preventDefault();
    const clean = mobile.replace(/\D/g, '');
    if (clean.length !== 10) {
      showToast('Enter a valid 10-digit mobile number', 'error');
      return;
    }
    if (!password || password.length < 4) {
      showToast('Password must be at least 4 characters', 'error');
      return;
    }

    if (mode === 'login') {
      const found = (customers || []).find((c) => c.mobile === clean && c.password === password);
      if (!found) {
        showToast('Invalid mobile number or password', 'error');
        return;
      }
      onSuccess(clean);
    } else {
      if ((customers || []).some((c) => c.mobile === clean)) {
        showToast('Mobile already registered. Please login.', 'error');
        setMode('login');
        return;
      }
      const newCust = { mobile: clean, password, createdAt: getTodayDate() };
      setCustomers((prev) => [...(prev || []), newCust]);
      onSyncDoc('customers', clean, newCust);
      onSuccess(clean);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0f4c5c]/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 shadow-2xl relative">
        <button type="button" onClick={onClose} className="absolute top-4 right-4 w-9 h-9 rounded-full bg-[#fffaf3] hover:bg-[#e36414] hover:text-white flex items-center justify-center">
          <IconClose />
        </button>
        <h2 className="text-2xl font-extrabold text-[#0f4c5c]">
          {mode === 'login' ? 'Customer Login' : 'Customer Register'}
        </h2>
        <p className="text-xs text-[#0f4c5c]/65 mt-1">10-digit Mobile Number &amp; Password only.</p>

        <div className="grid grid-cols-2 gap-2 mt-5 bg-[#fffaf3] p-1 rounded-xl border border-[#e8e2d9]">
          <button type="button" onClick={() => setMode('login')} className={`py-2 rounded-lg text-xs font-bold ${mode === 'login' ? 'bg-[#0f4c5c] text-white' : 'text-[#0f4c5c]/70'}`}>Login</button>
          <button type="button" onClick={() => setMode('register')} className={`py-2 rounded-lg text-xs font-bold ${mode === 'register' ? 'bg-[#e36414] text-white' : 'text-[#0f4c5c]/70'}`}>Register</button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <input type="tel" required maxLength={10} value={mobile} onChange={(e) => setMobile(e.target.value.replace(/\D/g, ''))} placeholder="10-Digit Mobile Number" className="w-full px-3.5 py-2.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9] text-sm" />
          <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" className="w-full px-3.5 py-2.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9] text-sm" />
          <button type="submit" className="w-full py-3 rounded-xl bg-[#e36414] hover:bg-[#c8550e] text-white font-bold text-sm">
            {mode === 'login' ? 'Login' : 'Register & Continue'}
          </button>
        </form>

        <button
          type="button"
          onClick={() => onSuccess('9830012345')}
          className="mt-3 w-full py-2.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9] hover:border-[#0f4c5c] text-xs font-bold text-[#0f4c5c]"
        >
          One-Click Demo Customer Login (9830012345 / uraan123)
        </button>
      </div>
    </div>
  );
}

// ============================================================================
// CLASSIC PACKAGE BOOKING & PAYMENT MODAL
// ============================================================================
function PackageBookingModal({ pkg, customerMobile, onClose, onConfirmBooking, onOpenInvoice }) {
  const pricing = calcDiscountedPrice(pkg.mrp, pkg.discountPercent);
  const [customerName, setCustomerName] = useState('Arjun Sen');
  const [mobile, setMobile] = useState(customerMobile || '');
  const [travelDate, setTravelDate] = useState(getTodayDate(7));
  const [guests, setGuests] = useState(2);
  const [paymentMethod, setPaymentMethod] = useState('UPI (GPay / PhonePe / Paytm)');
  const [upiId, setUpiId] = useState('uraan@upi');
  const [isProcessing, setIsProcessing] = useState(false);
  const [confirmed, setConfirmed] = useState(null);

  const safeGuests = Math.max(1, Number(guests) || 1);
  const baseMrpTotal = pricing.mrp * safeGuests;
  const discountAmount = pricing.savingsPerGuest * safeGuests;
  const taxableAmount = baseMrpTotal - discountAmount;
  const cgstAmount = Math.round(taxableAmount * 0.025);
  const sgstAmount = Math.round(taxableAmount * 0.025);
  const gstAmount = cgstAmount + sgstAmount;
  const totalAmount = taxableAmount + gstAmount;

  const handlePay = (e) => {
    e.preventDefault();
    setIsProcessing(true);
    window.setTimeout(() => {
      const record = onConfirmBooking({
        packageId: pkg.id,
        packageTitle: pkg.title,
        destination: pkg.destination,
        duration: pkg.duration,
        customerName: customerName.trim(),
        customerMobile: mobile.trim(),
        travelDate,
        guests: safeGuests,
        baseMrpTotal,
        discountPercent: pricing.discountPercent,
        discountAmount,
        taxableAmount,
        cgstAmount,
        sgstAmount,
        gstAmount,
        totalAmount,
        paymentMethod,
        paymentStatus: paymentMethod === 'Pay at Office / Cash' ? 'Pending' : 'Paid',
        bookingType: 'Customer',
        retailerId: null,
        retailerAgency: null,
        commissionEarned: 0,
        status: paymentMethod === 'Pay at Office / Cash' ? 'Pending' : 'Confirmed'
      });
      setIsProcessing(false);
      setConfirmed(record);
    }, 550);
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0f4c5c]/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-4xl w-full max-h-[92vh] overflow-y-auto shadow-2xl relative">
        <button type="button" onClick={onClose} className="absolute top-4 right-4 z-10 w-9 h-9 rounded-full bg-white/95 hover:bg-[#e36414] hover:text-white flex items-center justify-center shadow">
          <IconClose />
        </button>

        {confirmed ? (
          <div className="p-8 text-center max-w-md mx-auto space-y-4">
            <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
              <IconCheck className="w-8 h-8" />
            </div>
            <h3 className="text-2xl font-extrabold text-[#0f4c5c]">Booking Confirmed!</h3>
            <p className="text-xs text-[#0f4c5c]/70">Booking Code: <strong>{confirmed.bookingCode}</strong></p>
            <div className="bg-[#fffaf3] border border-[#e8e2d9] rounded-2xl p-4 text-left text-xs space-y-1.5">
              <div className="flex justify-between"><span>Package:</span><strong>{confirmed.packageTitle}</strong></div>
              <div className="flex justify-between"><span>Travel Date:</span><strong>{confirmed.travelDate}</strong></div>
              <div className="flex justify-between"><span>Guests:</span><strong>{confirmed.guests}</strong></div>
              <div className="flex justify-between pt-2 border-t border-[#e8e2d9]"><span>Grand Total:</span><strong className="text-[#e36414]">{formatINR(confirmed.totalAmount)}</strong></div>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <button type="button" onClick={() => onOpenInvoice(confirmed)} className="flex-1 py-3 rounded-xl bg-[#e36414] text-white font-bold text-xs">
                View / Download PDF Tax Invoice
              </button>
              <button type="button" onClick={onClose} className="sm:w-24 py-3 rounded-xl bg-[#0f4c5c] text-white font-bold text-xs">Done</button>
            </div>
          </div>
        ) : (
          <div>
            <div className="relative h-44 bg-gradient-to-br from-[#0f4c5c] to-[#e36414]">
              {pkg.imageUrl && (
                <img src={pkg.imageUrl} alt={pkg.title} onError={(e) => { e.currentTarget.style.display = 'none'; }} className="w-full h-full object-cover" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#0f4c5c]/90 via-[#0f4c5c]/30 to-transparent" />
              <div className="absolute bottom-4 left-6 right-6 text-white">
                <span className="px-2.5 py-0.5 rounded-full bg-[#e36414] text-[11px] font-bold">{pkg.duration} • {pkg.destination}</span>
                <h2 className="text-2xl font-extrabold mt-1">{pkg.title}</h2>
              </div>
            </div>

            <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-6 space-y-4">
                <h3 className="text-base font-extrabold text-[#0f4c5c]">Day-by-Day Itinerary</h3>
                <div className="space-y-2">
                  {(pkg.itinerary || []).map((d, i) => (
                    <div key={i} className="p-3 rounded-xl bg-[#fffaf3] border border-[#e8e2d9] text-xs">{d}</div>
                  ))}
                </div>
                <h3 className="text-base font-extrabold text-[#0f4c5c]">Inclusions</h3>
                <ul className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
                  {(pkg.inclusions || []).map((inc, i) => (
                    <li key={i}>✓ {inc}</li>
                  ))}
                </ul>
              </div>

              <div className="lg:col-span-6">
                <form onSubmit={handlePay} className="p-5 rounded-2xl bg-[#fffaf3] border border-[#e8e2d9] space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <input type="text" required value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Customer Name" className="px-3 py-2 rounded-xl bg-white border border-[#e8e2d9] text-xs" />
                    <input type="tel" required pattern="[0-9]{10}" maxLength={10} value={mobile} onChange={(e) => setMobile(e.target.value.replace(/\D/g, ''))} placeholder="10-Digit Mobile" className="px-3 py-2 rounded-xl bg-white border border-[#e8e2d9] text-xs" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold mb-1">Travel Date</label>
                      <input type="date" required min={getTodayDate()} value={travelDate} onChange={(e) => setTravelDate(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-[#e8e2d9] text-xs" />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold mb-1">Guests</label>
                      <input type="number" min={1} max={30} required value={guests} onChange={(e) => setGuests(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-[#e8e2d9] text-xs" />
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-white border border-[#e8e2d9] text-xs space-y-1">
                    <div className="flex justify-between"><span>MRP × {safeGuests}</span><span>{formatINR(baseMrpTotal)}</span></div>
                    <div className="flex justify-between text-emerald-700"><span>Package Discount ({pricing.discountPercent}%)</span><span>- {formatINR(discountAmount)}</span></div>
                    <div className="flex justify-between font-semibold"><span>Taxable Value</span><span>{formatINR(taxableAmount)}</span></div>
                    <div className="flex justify-between"><span>CGST (2.5%)</span><span>{formatINR(cgstAmount)}</span></div>
                    <div className="flex justify-between"><span>SGST (2.5%)</span><span>{formatINR(sgstAmount)}</span></div>
                    <div className="flex justify-between pt-2 border-t border-[#e8e2d9] font-extrabold text-[#e36414] text-sm"><span>Grand Total</span><span>{formatINR(totalAmount)}</span></div>
                  </div>
                  <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-[#e8e2d9] text-xs font-bold">
                    <option>UPI (GPay / PhonePe / Paytm)</option>
                    <option>Debit / Credit Card</option>
                    <option>Net Banking</option>
                    <option>Pay at Office / Cash</option>
                  </select>
                  {paymentMethod === 'UPI (GPay / PhonePe / Paytm)' && (
                    <div className="flex items-center gap-3 p-2.5 rounded-xl bg-white border border-[#e8e2d9]">
                      <IconQrMock />
                      <input type="text" value={upiId} onChange={(e) => setUpiId(e.target.value)} placeholder="yourname@upi" className="flex-1 px-2.5 py-2 rounded-lg bg-[#fffaf3] border border-[#e8e2d9] text-xs" />
                    </div>
                  )}
                  <button type="submit" disabled={isProcessing} className="w-full py-3 rounded-xl bg-[#e36414] hover:bg-[#c8550e] text-white font-bold text-sm shadow">
                    {isProcessing ? 'Processing Payment...' : `Pay ${formatINR(totalAmount)} & Confirm`}
                  </button>
                </form>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// CUSTOMER "PLAN YOUR OWN TOUR" REQUEST MODAL
// ============================================================================
function CustomTourRequestModal({ customerMobile, onClose, onSubmit, onViewMyPlans }) {
  const [fullName, setFullName] = useState('Arjun Sen');
  const [mobile, setMobile] = useState(customerMobile || '');
  const [pickupCity, setPickupCity] = useState('Kolkata');
  const [destinations, setDestinations] = useState('');
  const [startDate, setStartDate] = useState(getTodayDate(10));
  const [endDate, setEndDate] = useState(getTodayDate(14));
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);
  const [budgetAmount, setBudgetAmount] = useState('');
  const [hotelCategory, setHotelCategory] = useState('3-Star Standard');
  const [transport, setTransport] = useState('Private SUV / Innova');
  const [mealPlan, setMealPlan] = useState('Breakfast & Dinner (MAP)');
  const [details, setDetails] = useState('');
  const [submitted, setSubmitted] = useState(null);

  const dn = useMemo(() => calcDaysNights(startDate, endDate), [startDate, endDate]);

  const handleSubmit = (e) => {
    e.preventDefault();
    const record = onSubmit({
      fullName: fullName.trim(),
      mobile: mobile.trim(),
      pickupCity: pickupCity.trim(),
      destinations: destinations.trim(),
      startDate,
      endDate,
      durationLabel: dn ? dn.label : 'Flexible',
      adults: Math.max(1, Number(adults) || 1),
      children: Math.max(0, Number(children) || 0),
      budgetAmount: Number(budgetAmount) || 0,
      hotelCategory,
      transport,
      mealPlan,
      details: details.trim()
    });
    setSubmitted(record);
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0f4c5c]/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-3xl w-full max-h-[92vh] overflow-y-auto shadow-2xl relative">
        <button type="button" onClick={onClose} className="absolute top-4 right-4 z-10 w-9 h-9 rounded-full bg-white/95 hover:bg-[#e36414] hover:text-white flex items-center justify-center shadow">
          <IconClose />
        </button>

        {submitted ? (
          <div className="p-8 text-center max-w-md mx-auto space-y-4">
            <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
              <IconCheck className="w-8 h-8" />
            </div>
            <h3 className="text-2xl font-extrabold text-[#0f4c5c]">Request Submitted!</h3>
            <p className="text-xs text-[#0f4c5c]/70">
              Request ID: <strong className="text-[#e36414]">{submitted.requestId}</strong>. Our travel team will build a customised itinerary &amp; PDF quote for you!
            </p>
            <div className="flex gap-2 justify-center pt-2">
              <button type="button" onClick={onViewMyPlans} className="px-5 py-2.5 rounded-xl bg-[#e36414] text-white text-xs font-bold">
                Track in My Custom Plans
              </button>
              <button type="button" onClick={onClose} className="px-5 py-2.5 rounded-xl bg-[#0f4c5c] text-white text-xs font-bold">Done</button>
            </div>
          </div>
        ) : (
          <div>
            <div className="bg-[#0f4c5c] text-white p-6">
              <span className="inline-block px-3 py-0.5 rounded-full bg-[#e36414] text-[10px] font-bold uppercase mb-2">No Advance Payment Needed</span>
              <h2 className="text-2xl font-extrabold">Plan Your Own Tour</h2>
              <p className="text-xs text-white/80 mt-1">Share your preferences and receive a customised itinerary from URAAN Admin.</p>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Your Full Name" className="px-3.5 py-2.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
                <input type="tel" required pattern="[0-9]{10}" maxLength={10} value={mobile} onChange={(e) => setMobile(e.target.value.replace(/\D/g, ''))} placeholder="10-Digit Mobile" className="px-3.5 py-2.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
                <input type="text" required value={pickupCity} onChange={(e) => setPickupCity(e.target.value)} placeholder="Pickup City" className="px-3.5 py-2.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
                <input type="text" required value={destinations} onChange={(e) => setDestinations(e.target.value)} placeholder="Destinations (e.g., Sikkim, Darjeeling)" className="px-3.5 py-2.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">Start Date *</label>
                  <input type="date" required min={getTodayDate()} value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full px-3.5 py-2.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
                </div>
                <div>
                  <div className="flex justify-between mb-1">
                    <label className="font-bold">End Date *</label>
                    {dn && <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">{dn.label}</span>}
                  </div>
                  <input type="date" required min={startDate} value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full px-3.5 py-2.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold mb-1">Adults</label>
                  <input type="number" min={1} max={50} value={adults} onChange={(e) => setAdults(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
                </div>
                <div>
                  <label className="block font-bold mb-1">Children</label>
                  <input type="number" min={0} max={30} value={children} onChange={(e) => setChildren(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
                </div>
                <div>
                  <label className="block font-bold mb-1">Budget (₹)</label>
                  <input type="number" min={1000} value={budgetAmount} onChange={(e) => setBudgetAmount(e.target.value)} placeholder="45000" className="w-full px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select value={hotelCategory} onChange={(e) => setHotelCategory(e.target.value)} className="px-3 py-2.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9] font-semibold">
                  <option>Budget</option><option>3-Star Standard</option><option>4-Star Deluxe</option><option>5-Star Luxury</option><option>Homestay/Resort</option>
                </select>
                <select value={transport} onChange={(e) => setTransport(e.target.value)} className="px-3 py-2.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9] font-semibold">
                  <option>Private Sedan</option><option>Private SUV / Innova</option><option>Tempo Traveller</option><option>Train + Local Cab</option><option>Flight + Local Cab</option>
                </select>
                <select value={mealPlan} onChange={(e) => setMealPlan(e.target.value)} className="px-3 py-2.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9] font-semibold">
                  <option>Room Only (EP)</option><option>Breakfast (CP)</option><option>Breakfast &amp; Dinner (MAP)</option><option>All Meals (AP)</option>
                </select>
              </div>
              <textarea rows={3} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="Wish list / sightseeing spots / senior citizen notes / honeymoon decor..." className="w-full px-3.5 py-2.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
              <button type="submit" className="w-full py-3 rounded-xl bg-[#e36414] hover:bg-[#c8550e] text-white font-bold text-sm shadow">
                Submit Custom Tour Request
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// MY BOOKINGS & MY CUSTOM PLANS DRAWER
// ============================================================================
function MyBookingsDrawer({
  bookings,
  customRequests,
  activeTab,
  setActiveTab,
  customerMobile,
  onClose,
  onCancel,
  onOpenInvoice,
  onViewProposal,
  onPrintProposal,
  onOpenCustomRequest,
  onLogout
}) {
  return (
    <div className="fixed inset-0 z-50 bg-[#0f4c5c]/60 backdrop-blur-sm flex justify-end">
      <div className="bg-white w-full max-w-md h-full shadow-2xl flex flex-col">
        <div className="p-5 border-b border-[#e8e2d9] flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase text-[#e36414]">+91 {customerMobile}</span>
            <h3 className="text-xl font-extrabold text-[#0f4c5c]">My Bookings</h3>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onLogout} className="px-2.5 py-1.5 rounded-lg border border-[#e8e2d9] text-xs font-semibold hover:text-red-600">Logout</button>
            <button type="button" onClick={onClose} className="w-8 h-8 rounded-full bg-[#fffaf3] hover:bg-[#e36414] hover:text-white flex items-center justify-center"><IconClose /></button>
          </div>
        </div>

        <div className="px-5 py-3 border-b border-[#e8e2d9] grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setActiveTab('bookings')} className={`py-2 rounded-xl text-xs font-bold ${activeTab === 'bookings' ? 'bg-[#0f4c5c] text-white' : 'bg-[#fffaf3] border border-[#e8e2d9]'}`}>
            Booked Packages ({bookings.length})
          </button>
          <button type="button" onClick={() => setActiveTab('plans')} className={`py-2 rounded-xl text-xs font-bold ${activeTab === 'plans' ? 'bg-[#e36414] text-white' : 'bg-[#fffaf3] border border-[#e8e2d9]'}`}>
            My Custom Plans ({customRequests.length})
          </button>
        </div>

        <div className="p-5 flex-1 overflow-y-auto space-y-3">
          {activeTab === 'bookings' ? (
            bookings.length === 0 ? (
              <div className="p-6 rounded-2xl bg-[#fffaf3] border border-[#e8e2d9] text-center text-xs text-[#0f4c5c]/65">No booked packages yet.</div>
            ) : (
              bookings.map((b) => (
                <div key={b.id} className="p-4 rounded-2xl bg-[#fffaf3] border border-[#e8e2d9] space-y-2 text-xs">
                  <div className="flex justify-between items-center">
                    <span className="font-extrabold text-[#e36414]">{b.bookingCode}</span>
                    <StatusBadge status={b.status} />
                  </div>
                  <p className="font-bold text-sm text-[#0f4c5c]">{b.packageTitle}</p>
                  <p className="text-[#0f4c5c]/70">{b.travelDate} • {b.guests} Guest(s) • <strong>{formatINR(b.totalAmount)}</strong></p>
                  <div className="flex gap-2 pt-1">
                    <button type="button" onClick={() => onOpenInvoice(b)} className="px-3 py-1.5 rounded-lg bg-[#0f4c5c] text-white font-bold">PDF Invoice</button>
                    {b.status !== 'Cancelled' && (
                      <button type="button" onClick={() => onCancel(b.id)} className="px-3 py-1.5 rounded-lg bg-red-50 text-red-700 font-bold">Cancel</button>
                    )}
                  </div>
                </div>
              ))
            )
          ) : customRequests.length === 0 ? (
            <div className="p-6 rounded-2xl bg-[#fffaf3] border border-[#e8e2d9] text-center space-y-3">
              <p className="text-xs text-[#0f4c5c]/65">No custom tour plans yet.</p>
              <button type="button" onClick={onOpenCustomRequest} className="px-4 py-2 rounded-xl bg-[#e36414] text-white text-xs font-bold">+ Create Custom Plan</button>
            </div>
          ) : (
            customRequests.map((req) => (
              <div key={req.id} className="p-4 rounded-2xl bg-[#fffaf3] border border-[#e8e2d9] space-y-2 text-xs">
                <div className="flex justify-between items-center">
                  <span className="font-extrabold text-[#e36414]">{req.requestId}</span>
                  <StatusBadge status={req.status} />
                </div>
                <p className="font-bold text-sm text-[#0f4c5c]">{req.customPlan?.planTitle || `${req.pickupCity} → ${req.destinations}`}</p>
                <p className="text-[#0f4c5c]/70">{req.startDate} to {req.endDate || 'TBD'} ({req.durationLabel})</p>
                {req.adminQuote !== null && req.adminQuote !== undefined && (
                  <p className="font-extrabold text-emerald-700">Admin Quoted Total: {formatINR(req.adminQuote)}</p>
                )}
                {req.adminReply && (
                  <p className="p-2.5 rounded-xl bg-white border border-[#e8e2d9] text-[#0f4c5c]/80 italic">"{req.adminReply}"</p>
                )}
                {req.customPlan && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button type="button" onClick={() => onViewProposal(req)} className="px-3 py-1.5 rounded-lg bg-[#e36414] hover:bg-[#c8550e] text-white font-bold">
                      View Full Custom Plan
                    </button>
                    <button type="button" onClick={() => onPrintProposal(req)} className="px-3 py-1.5 rounded-lg bg-[#0f4c5c] text-white font-bold">
                      Download Plan PDF
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// CUSTOMER CUSTOM PLAN PROPOSAL VIEWER MODAL
// ============================================================================
function CustomerProposalModal({ req, onClose, onPrintPdf, onRequestChanges, onAcceptAndBook }) {
  const plan = req.customPlan;
  const [showRevisionBox, setShowRevisionBox] = useState(false);
  const [feedback, setFeedback] = useState('');

  if (!plan) return null;
  const pricing = calcPlanPricing(plan.baseCost, plan.discountType, plan.discountValue, plan.gstRate);
  const dn = calcDaysNights(plan.startDate || req.startDate, plan.endDate || req.endDate);

  return (
    <div className="fixed inset-0 z-[55] bg-[#0f4c5c]/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-4xl w-full max-h-[92vh] overflow-y-auto shadow-2xl relative">
        <button type="button" onClick={onClose} className="absolute top-4 right-4 z-10 w-9 h-9 rounded-full bg-white/95 hover:bg-[#e36414] hover:text-white flex items-center justify-center shadow">
          <IconClose />
        </button>

        <div className="bg-gradient-to-r from-[#0f4c5c] to-[#0c3642] text-white p-6 pr-14">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className="px-2.5 py-0.5 rounded-full bg-[#e36414] text-[11px] font-bold">{req.requestId}</span>
            <StatusBadge status={req.status} />
            {plan.validTill && <span className="text-[11px] text-white/80">Valid Till: <strong>{plan.validTill}</strong></span>}
          </div>
          <h2 className="text-2xl font-extrabold">{plan.planTitle || req.destinations}</h2>
          <p className="text-xs text-white/80 mt-1">
            {plan.destinations || req.destinations} • Pickup/Drop: {plan.pickupDrop || req.pickupCity} • {dn ? dn.label : req.durationLabel}
          </p>
        </div>

        <div className="p-6 space-y-6 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3.5 rounded-2xl bg-[#fffaf3] border border-[#e8e2d9]">
              <p className="text-[10px] font-bold uppercase text-[#0f4c5c]/60">Hotel</p>
              <p className="font-bold text-[#0f4c5c] mt-1">{plan.hotelDetails || req.hotelCategory}</p>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#fffaf3] border border-[#e8e2d9]">
              <p className="text-[10px] font-bold uppercase text-[#0f4c5c]/60">Transport</p>
              <p className="font-bold text-[#0f4c5c] mt-1">{plan.transportDetails || req.transport}</p>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#fffaf3] border border-[#e8e2d9]">
              <p className="text-[10px] font-bold uppercase text-[#0f4c5c]/60">Meals</p>
              <p className="font-bold text-[#0f4c5c] mt-1">{plan.mealPlan || req.mealPlan}</p>
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-base font-extrabold text-[#0f4c5c]">Day-by-Day Customised Itinerary</h3>
            {(plan.itinerary || []).map((d, idx) => (
              <div key={idx} className="p-4 rounded-2xl bg-[#fffaf3] border border-[#e8e2d9] flex gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#0f4c5c] text-white font-extrabold flex items-center justify-center shrink-0">D{d.day}</div>
                <div className="flex-1 space-y-1">
                  <h4 className="font-bold text-sm text-[#0f4c5c]">{d.title}</h4>
                  <p className="text-[#0f4c5c]/80">{d.details}</p>
                  <p className="text-[11px] font-semibold text-[#e36414]">Stay: {d.stay || '—'} • Meals: {d.meals || '—'}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200">
              <h4 className="font-bold uppercase text-[11px] text-emerald-800 mb-2">Inclusions</h4>
              <ul className="space-y-1">{(plan.inclusions || []).map((inc, i) => <li key={i}>✓ {inc}</li>)}</ul>
            </div>
            <div className="p-4 rounded-2xl bg-red-50 border border-red-200">
              <h4 className="font-bold uppercase text-[11px] text-red-800 mb-2">Exclusions</h4>
              <ul className="space-y-1">{(plan.exclusions || []).map((exc, i) => <li key={i}>✕ {exc}</li>)}</ul>
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-[#fffaf3] border border-[#e8e2d9] space-y-1.5">
            <div className="flex justify-between"><span>Base Package Cost</span><span>{formatINR(pricing.baseCost)}</span></div>
            <div className="flex justify-between text-emerald-700"><span>Special Discount</span><span>- {formatINR(pricing.discountAmount)}</span></div>
            <div className="flex justify-between"><span>Taxable Value</span><span>{formatINR(pricing.taxableValue)}</span></div>
            <div className="flex justify-between"><span>GST ({pricing.gstRate}%)</span><span>{formatINR(pricing.gstAmount)}</span></div>
            <div className="flex justify-between pt-2 border-t-2 border-[#0f4c5c] text-base font-extrabold text-[#e36414]">
              <span>Final Grand Total</span><span>{formatINR(pricing.grandTotal)}</span>
            </div>
          </div>

          {showRevisionBox && (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 space-y-2">
              <label className="block font-bold text-amber-900">What changes would you like?</label>
              <textarea rows={2} value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="Type your requested changes..." className="w-full px-3 py-2 rounded-xl bg-white border border-amber-300" />
              <div className="flex gap-2 justify-end">
                <button type="button" onClick={() => setShowRevisionBox(false)} className="px-3 py-1.5 rounded-lg border border-amber-300 font-bold">Cancel</button>
                <button
                  type="button"
                  onClick={() => {
                    if (!feedback.trim()) return;
                    onRequestChanges(req.id, feedback.trim());
                    setFeedback('');
                    setShowRevisionBox(false);
                  }}
                  className="px-4 py-1.5 rounded-lg bg-[#e36414] text-white font-bold"
                >
                  Submit Change Request
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-3 justify-end pt-2 border-t border-[#e8e2d9]">
            <button type="button" onClick={() => onPrintPdf(req)} className="px-4 py-2.5 rounded-xl bg-[#0f4c5c] text-white font-bold">
              Download / Print PDF Proposal
            </button>
            {req.status !== 'Confirmed' && (
              <button type="button" onClick={() => setShowRevisionBox((v) => !v)} className="px-4 py-2.5 rounded-xl border border-[#e36414] text-[#e36414] font-bold">
                Request Changes
              </button>
            )}
            <button
              type="button"
              disabled={req.status === 'Confirmed'}
              onClick={() => onAcceptAndBook(req)}
              className={`px-5 py-2.5 rounded-xl font-extrabold text-white shadow ${
                req.status === 'Confirmed' ? 'bg-emerald-600 opacity-75 cursor-not-allowed' : 'bg-[#e36414] hover:bg-[#c8550e]'
              }`}
            >
              {req.status === 'Confirmed' ? `Confirmed (${req.bookingCode || 'Booked'})` : 'Accept & Book This Plan'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// PAYMENT MODAL FOR ACCEPTING A CUSTOMISED PLAN
// ============================================================================
function ProposalPaymentModal({ req, onClose, onConfirmPay }) {
  const plan = req.customPlan;
  const pricing = calcPlanPricing(plan.baseCost, plan.discountType, plan.discountValue, plan.gstRate);
  const [method, setMethod] = useState('UPI (GPay / PhonePe / Paytm)');
  const [processing, setProcessing] = useState(false);

  const handlePay = (e) => {
    e.preventDefault();
    setProcessing(true);
    window.setTimeout(() => {
      onConfirmPay(req, method);
      setProcessing(false);
    }, 550);
  };

  return (
    <div className="fixed inset-0 z-[65] bg-[#0f4c5c]/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl relative">
        <button type="button" onClick={onClose} className="absolute top-4 right-4 w-8 h-8 rounded-full bg-[#fffaf3] hover:bg-[#e36414] hover:text-white flex items-center justify-center">
          <IconClose />
        </button>
        <h3 className="text-xl font-extrabold text-[#0f4c5c]">Accept &amp; Book Custom Plan</h3>
        <p className="text-xs text-[#0f4c5c]/70 mt-1">{plan.planTitle}</p>

        <form onSubmit={handlePay} className="mt-4 space-y-4 text-xs">
          <div className="p-3.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9] flex justify-between items-center">
            <span>Total Payable</span>
            <strong className="text-lg text-[#e36414]">{formatINR(pricing.grandTotal)}</strong>
          </div>
          <select value={method} onChange={(e) => setMethod(e.target.value)} className="w-full px-3 py-2.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9] font-bold">
            <option>UPI (GPay / PhonePe / Paytm)</option>
            <option>Debit / Credit Card</option>
            <option>Net Banking</option>
            <option>Pay at Office / Cash</option>
          </select>
          {method === 'UPI (GPay / PhonePe / Paytm)' && (
            <div className="flex items-center gap-3 p-3 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]">
              <IconQrMock />
              <p className="text-[11px] text-[#0f4c5c]/80">Scan QR with GPay / PhonePe / Paytm or click confirm to simulate instant UPI payment.</p>
            </div>
          )}
          <button type="submit" disabled={processing} className="w-full py-3 rounded-xl bg-[#e36414] hover:bg-[#c8550e] text-white font-bold text-sm shadow">
            {processing ? 'Processing...' : `Pay ${formatINR(pricing.grandTotal)} & Confirm Booking`}
          </button>
        </form>
      </div>
    </div>
  );
}

// ============================================================================
// TAX INVOICE MODAL
// ============================================================================
function InvoiceModal({ booking, onClose, showToast }) {
  return (
    <div className="fixed inset-0 z-[70] bg-[#0f4c5c]/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-8 shadow-2xl relative">
        <button type="button" onClick={onClose} className="absolute top-4 right-4 w-9 h-9 rounded-full bg-[#fffaf3] hover:bg-[#e36414] hover:text-white flex items-center justify-center">
          <IconClose />
        </button>
        <div className="border-b-2 border-[#0f4c5c] pb-4 flex flex-wrap justify-between gap-4 pr-10">
          <div>
            <h2 className="text-2xl font-extrabold text-[#0f4c5c]">URAAN Tours &amp; Travels</h2>
            <p className="text-[11px] font-bold uppercase tracking-widest text-[#e36414]">Official Tax Invoice</p>
          </div>
          <div className="text-xs sm:text-right">
            <p><strong>Invoice:</strong> {booking.invoiceNumber || generateInvoiceNo(booking.bookingCode)}</p>
            <p><strong>Booking:</strong> {booking.bookingCode}</p>
            <p><strong>Date:</strong> {booking.createdAt}</p>
          </div>
        </div>
        <div className="py-4 text-xs space-y-1.5">
          <p className="font-bold text-sm text-[#0f4c5c]">{booking.customerName} (+91 {booking.customerMobile})</p>
          <p className="text-[#0f4c5c]/70">{booking.packageTitle} • {booking.travelDate} • {booking.guests} Guest(s)</p>
          <p className="text-[#0f4c5c]/70">Payment Method: <strong>{booking.paymentMethod}</strong></p>
          <div className="pt-3 space-y-1">
            <div className="flex justify-between"><span>Base MRP Total</span><span>{formatINR(booking.baseMrpTotal)}</span></div>
            <div className="flex justify-between text-emerald-700"><span>Discount ({booking.discountPercent || 0}%)</span><span>- {formatINR(booking.discountAmount)}</span></div>
            <div className="flex justify-between font-semibold"><span>Taxable Value</span><span>{formatINR(booking.taxableAmount)}</span></div>
            <div className="flex justify-between"><span>CGST (2.5%)</span><span>{formatINR(booking.cgstAmount || Math.round((booking.gstAmount || 0) / 2))}</span></div>
            <div className="flex justify-between"><span>SGST (2.5%)</span><span>{formatINR(booking.sgstAmount || Math.round((booking.gstAmount || 0) / 2))}</span></div>
            <div className="flex justify-between pt-2 border-t-2 border-[#0f4c5c] text-base font-extrabold text-[#e36414]"><span>Grand Total</span><span>{formatINR(booking.totalAmount)}</span></div>
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-[#e8e2d9] text-xs font-bold">Close</button>
          <button
            type="button"
            onClick={() => {
              const ok = printTaxInvoicePdf(booking);
              if (!ok) showToast('Popup blocked. Please allow popups.', 'error');
            }}
            className="px-5 py-2 rounded-xl bg-[#e36414] text-white text-xs font-bold"
          >
            Download / Print PDF
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// PORTAL 2: RETAILER (B2B) PORTAL
// ============================================================================
function RetailerPortalView({
  retailers,
  setRetailers,
  retailerSession,
  setRetailerSession,
  packages,
  bookings,
  onSaveBooking,
  onSyncDoc,
  onOpenInvoice,
  showToast
}) {
  const [authMode, setAuthMode] = useState('login');
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [agency, setAgency] = useState('');
  const [fullName, setFullName] = useState('');

  const activePackages = useMemo(() => (packages || []).filter((p) => p && p.active), [packages]);
  const [selectedPkgId, setSelectedPkgId] = useState(() => activePackages[0]?.id || '');
  const [custName, setCustName] = useState('');
  const [custMobile, setCustMobile] = useState('');
  const [travelDate, setTravelDate] = useState(getTodayDate(7));
  const [guests, setGuests] = useState(2);

  const currentRetailer = (retailers || []).find((r) => r.mobile === retailerSession);

  if (!currentRetailer) {
    const handleAuth = (e) => {
      e.preventDefault();
      const clean = mobile.replace(/\D/g, '');
      if (authMode === 'login') {
        const found = (retailers || []).find((r) => r.mobile === clean && r.password === password);
        if (!found) {
          showToast('Invalid retailer credentials', 'error');
          return;
        }
        setRetailerSession(found.mobile);
        showToast(`Welcome, ${found.agency}!`, 'success');
      } else {
        if ((retailers || []).some((r) => r.mobile === clean)) {
          showToast('Mobile already registered', 'error');
          return;
        }
        const newRet = {
          id: 'ret-' + Date.now(),
          agency: agency.trim(),
          name: fullName.trim(),
          mobile: clean,
          password,
          walletBalance: 0,
          commissionPercent: 10,
          isApproved: false,
          createdAt: getTodayDate()
        };
        setRetailers((prev) => [...(prev || []), newRet]);
        onSyncDoc('retailers', newRet.id, newRet);
        setRetailerSession(newRet.mobile);
        showToast('Registered! Pending Admin approval.', 'info');
      }
    };

    return (
      <section className="max-w-md mx-auto px-4 py-14">
        <div className="bg-white rounded-3xl border border-[#e8e2d9] shadow-lg p-7">
          <span className="text-[11px] font-bold uppercase tracking-widest text-[#e36414]">B2B Partner</span>
          <h2 className="text-2xl font-extrabold text-[#0f4c5c] mt-1">Retailer Portal</h2>
          <div className="grid grid-cols-2 gap-2 mt-4 bg-[#fffaf3] p-1 rounded-xl border border-[#e8e2d9]">
            <button type="button" onClick={() => setAuthMode('login')} className={`py-2 rounded-lg text-xs font-bold ${authMode === 'login' ? 'bg-[#0f4c5c] text-white' : ''}`}>Login</button>
            <button type="button" onClick={() => setAuthMode('register')} className={`py-2 rounded-lg text-xs font-bold ${authMode === 'register' ? 'bg-[#e36414] text-white' : ''}`}>Register</button>
          </div>
          <form onSubmit={handleAuth} className="mt-4 space-y-3 text-xs">
            {authMode === 'register' && (
              <>
                <input type="text" required value={agency} onChange={(e) => setAgency(e.target.value)} placeholder="Agency Name" className="w-full px-3.5 py-2.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
                <input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Owner Name" className="w-full px-3.5 py-2.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
              </>
            )}
            <input type="tel" required maxLength={10} value={mobile} onChange={(e) => setMobile(e.target.value.replace(/\D/g, ''))} placeholder="10-Digit Mobile" className="w-full px-3.5 py-2.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
            <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" className="w-full px-3.5 py-2.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
            <button type="submit" className="w-full py-3 rounded-xl bg-[#e36414] text-white font-bold text-sm">
              {authMode === 'login' ? 'Login' : 'Register'}
            </button>
          </form>
          <button
            type="button"
            onClick={() => {
              setRetailerSession('9876543210');
              showToast('Logged in as Bengal Horizon Travels', 'success');
            }}
            className="mt-3 w-full py-2.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9] text-xs font-bold text-[#0f4c5c]"
          >
            One-Click Demo Retailer Login (9876543210 / retailer123)
          </button>
        </div>
      </section>
    );
  }

  const myB2bBookings = (bookings || []).filter((b) => b.retailerId === currentRetailer.id);
  const totalCommission = myB2bBookings.reduce((sum, b) => sum + (Number(b.commissionEarned) || 0), 0);
  const pkg = activePackages.find((p) => p.id === selectedPkgId) || activePackages[0];
  const pr = pkg ? calcDiscountedPrice(pkg.mrp, pkg.discountPercent) : { mrp: 0, discountPercent: 0, savingsPerGuest: 0 };
  const safeGuests = Math.max(1, Number(guests) || 1);
  const baseMrpTotal = pr.mrp * safeGuests;
  const discountAmount = pr.savingsPerGuest * safeGuests;
  const taxableAmount = baseMrpTotal - discountAmount;
  const cgstAmount = Math.round(taxableAmount * 0.025);
  const sgstAmount = Math.round(taxableAmount * 0.025);
  const gstAmount = cgstAmount + sgstAmount;
  const customerPayable = taxableAmount + gstAmount;
  const commission = Math.round((taxableAmount * (Number(currentRetailer.commissionPercent) || 0)) / 100);
  const netDeduction = customerPayable - commission;

  const handleBook = (e) => {
    e.preventDefault();
    if (!currentRetailer.isApproved) {
      showToast('Account pending Admin approval.', 'error');
      return;
    }
    if (currentRetailer.walletBalance < netDeduction) {
      showToast(`Insufficient wallet balance! Required: ${formatINR(netDeduction)}`, 'error');
      return;
    }
    const updatedRetailer = { ...currentRetailer, walletBalance: currentRetailer.walletBalance - netDeduction };
    setRetailers((prev) => prev.map((r) => (r.id === currentRetailer.id ? updatedRetailer : r)));
    onSyncDoc('retailers', updatedRetailer.id, updatedRetailer);
    onSaveBooking({
      packageId: pkg.id,
      packageTitle: pkg.title,
      destination: pkg.destination,
      duration: pkg.duration,
      customerName: custName.trim(),
      customerMobile: custMobile.trim(),
      travelDate,
      guests: safeGuests,
      baseMrpTotal,
      discountPercent: pr.discountPercent,
      discountAmount,
      taxableAmount,
      cgstAmount,
      sgstAmount,
      gstAmount,
      totalAmount: customerPayable,
      paymentMethod: 'Retailer B2B Wallet',
      paymentStatus: 'Paid',
      bookingType: 'Retailer',
      retailerId: currentRetailer.id,
      retailerAgency: currentRetailer.agency,
      commissionEarned: commission,
      status: 'Confirmed'
    });
    setCustName('');
    setCustMobile('');
  };

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-xs font-bold uppercase text-[#e36414]">B2B Dashboard</span>
          <h1 className="text-3xl font-extrabold text-[#0f4c5c]">{currentRetailer.agency}</h1>
        </div>
        <button type="button" onClick={() => setRetailerSession('')} className="px-4 py-2 rounded-xl border border-[#e8e2d9] bg-white text-xs font-bold">Logout</button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-[#e8e2d9]"><p className="text-[11px] font-bold uppercase text-[#0f4c5c]/60">Wallet Balance</p><p className="text-2xl font-extrabold mt-1">{formatINR(currentRetailer.walletBalance)}</p></div>
        <div className="bg-white p-5 rounded-2xl border border-[#e8e2d9]"><p className="text-[11px] font-bold uppercase text-[#0f4c5c]/60">Commission Rate</p><p className="text-2xl font-extrabold text-[#e36414] mt-1">{currentRetailer.commissionPercent}%</p></div>
        <div className="bg-white p-5 rounded-2xl border border-[#e8e2d9]"><p className="text-[11px] font-bold uppercase text-[#0f4c5c]/60">Total Commission</p><p className="text-2xl font-extrabold text-emerald-700 mt-1">{formatINR(totalCommission)}</p></div>
        <div className="bg-white p-5 rounded-2xl border border-[#e8e2d9]"><p className="text-[11px] font-bold uppercase text-[#0f4c5c]/60">Total Bookings</p><p className="text-2xl font-extrabold mt-1">{myB2bBookings.length}</p></div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form onSubmit={handleBook} className="lg:col-span-5 bg-white rounded-3xl border border-[#e8e2d9] p-6 space-y-3 text-xs">
          <h3 className="text-lg font-extrabold text-[#0f4c5c]">New B2B Package Booking</h3>
          <select value={pkg?.id || ''} onChange={(e) => setSelectedPkgId(e.target.value)} className="w-full px-3 py-2.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9] font-bold">
            {activePackages.map((p) => (
              <option key={p.id} value={p.id}>{p.title} ({formatINR(calcDiscountedPrice(p.mrp, p.discountPercent).finalPrice)})</option>
            ))}
          </select>
          <input type="text" required value={custName} onChange={(e) => setCustName(e.target.value)} placeholder="Customer Name" className="w-full px-3 py-2.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
          <input type="tel" required pattern="[0-9]{10}" maxLength={10} value={custMobile} onChange={(e) => setCustMobile(e.target.value.replace(/\D/g, ''))} placeholder="Customer 10-Digit Mobile" className="w-full px-3 py-2.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
          <div className="grid grid-cols-2 gap-3">
            <input type="date" required min={getTodayDate()} value={travelDate} onChange={(e) => setTravelDate(e.target.value)} className="px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
            <input type="number" min={1} max={30} required value={guests} onChange={(e) => setGuests(e.target.value)} className="px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
          </div>
          <div className="p-3 rounded-xl bg-[#fffaf3] border border-[#e8e2d9] space-y-1">
            <div className="flex justify-between"><span>Customer Payable (incl. GST)</span><strong>{formatINR(customerPayable)}</strong></div>
            <div className="flex justify-between text-emerald-700"><span>Your Commission</span><strong>+ {formatINR(commission)}</strong></div>
            <div className="flex justify-between pt-2 border-t border-[#e8e2d9] font-extrabold text-[#e36414]"><span>Net Wallet Deduction</span><span>{formatINR(netDeduction)}</span></div>
          </div>
          <button type="submit" className="w-full py-3 rounded-xl bg-[#e36414] text-white font-bold">Book via Wallet</button>
        </form>

        <div className="lg:col-span-7 bg-white rounded-3xl border border-[#e8e2d9] p-6 overflow-x-auto">
          <h3 className="text-lg font-extrabold text-[#0f4c5c] mb-3">My Retailer Bookings</h3>
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#e8e2d9] text-[#0f4c5c]/60 uppercase">
                <th className="py-2 pr-2">Code</th>
                <th className="py-2 pr-2">Customer</th>
                <th className="py-2 pr-2">Total</th>
                <th className="py-2 pr-2">Commission</th>
                <th className="py-2 text-right">PDF</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e8e2d9]">
              {myB2bBookings.map((b) => (
                <tr key={b.id}>
                  <td className="py-2.5 pr-2 font-bold text-[#e36414]">{b.bookingCode}</td>
                  <td className="py-2.5 pr-2">{b.customerName}</td>
                  <td className="py-2.5 pr-2">{formatINR(b.totalAmount)}</td>
                  <td className="py-2.5 pr-2 font-bold text-emerald-700">{formatINR(b.commissionEarned)}</td>
                  <td className="py-2.5 text-right">
                    <button type="button" onClick={() => onOpenInvoice(b)} className="px-2.5 py-1 rounded-lg bg-[#0f4c5c] text-white font-bold">PDF Invoice</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

// ============================================================================
// PORTAL 3: ADMIN PORTAL
// ============================================================================
const ADMIN_SECRET_CODE = "URAAN2026"; // Nijer secret code ekhane set korun

function AdminAuth({ onSuccess, showToast }) {
  const [mode, setMode] = useState("login"); // "login" | "signup" | "reset"
  const [admins, setAdmins] = useState(() => {
    const saved = localStorage.getItem("uraan_admins");
    return saved
      ? JSON.parse(saved)
      : [{ name: "Super Admin", email: "admin@uraantravels.in", password: "Uraan@123" }];
  });

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [secretCode, setSecretCode] = useState("");

  const saveAdmins = (updatedList) => {
    setAdmins(updatedList);
    localStorage.setItem("uraan_admins", JSON.stringify(updatedList));
  };

  const switchMode = (newMode) => {
    setMode(newMode);
    setPassword("");
    setSecretCode("");
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();

    if (mode === "login") {
      const found = admins.find(
        (a) => a.email.toLowerCase() === cleanEmail && a.password === password
      );
      if (!found) {
        showToast("Invalid email or password!", "error");
        return;
      }
      showToast("Logged in as Admin", "success");
      onSuccess();
      return;
    }

    if (secretCode !== ADMIN_SECRET_CODE) {
      showToast("Invalid Secret Admin Code!", "error");
      return;
    }

    if (password.length < 6) {
      showToast("Password kompokkhe 6 character-er hote hobe", "error");
      return;
    }

    if (mode === "signup") {
      if (admins.some((a) => a.email.toLowerCase() === cleanEmail)) {
        showToast("Ei email diye agei Admin account ache!", "error");
        return;
      }
      saveAdmins([...admins, { name: name.trim(), email: cleanEmail, password }]);
      showToast("Admin account created! Ebar login korun.", "success");
      switchMode("login");
    } else if (mode === "reset") {
      if (!admins.some((a) => a.email.toLowerCase() === cleanEmail)) {
        showToast("Ei email-e kono Admin account pawa jayni!", "error");
        return;
      }
      const updated = admins.map((a) =>
        a.email.toLowerCase() === cleanEmail ? { ...a, password } : a
      );
      saveAdmins(updated);
      showToast("Password reset successful! Ebar login korun.", "success");
      switchMode("login");
    }
  };

  return (
    <section className="max-w-md mx-auto px-4 py-14">
      <div className="bg-white rounded-3xl border border-[#e8e2d9] shadow-lg p-7">
        <span className="text-[11px] font-bold uppercase tracking-widest text-[#e36414]">
          Operations Control
        </span>
        <h2 className="text-2xl font-extrabold text-[#0f4c5c] mt-1 mb-4">
          {mode === "login" && "Admin Portal Login"}
          {mode === "signup" && "Admin Sign Up"}
          {mode === "reset" && "Reset Admin Password"}
        </h2>

        <div className="flex gap-2 mb-5 bg-gray-100 p-1 rounded-xl text-sm font-semibold">
          <button
            type="button"
            onClick={() => switchMode("login")}
            className={`flex-1 py-1.5 rounded-lg ${
              mode === "login" ? "bg-white shadow text-[#0f4c5c]" : "text-gray-500"
            }`}
          >
            Login
          </button>
          <button
            type="button"
            onClick={() => switchMode("signup")}
            className={`flex-1 py-1.5 rounded-lg ${
              mode === "signup" ? "bg-white shadow text-[#0f4c5c]" : "text-gray-500"
            }`}
          >
            Sign Up
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === "signup" && (
            <input
              type="text"
              placeholder="Full Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full p-2.5 border rounded-xl text-sm"
              required
            />
          )}

          <input
            type="email"
            placeholder="Admin Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full p-2.5 border rounded-xl text-sm"
            required
          />

          <input
            type="password"
            placeholder={mode === "reset" ? "New Password" : "Password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full p-2.5 border rounded-xl text-sm"
            required
          />

          {(mode === "signup" || mode === "reset") && (
            <input
              type="password"
              placeholder="Secret Admin Code"
              value={secretCode}
              onChange={(e) => setSecretCode(e.target.value)}
              className="w-full p-2.5 border rounded-xl text-sm"
              required
            />
          )}

          <button
            type="submit"
            className="w-full py-2.5 bg-[#0f4c5c] text-white rounded-xl text-sm font-bold hover:opacity-95"
          >
            {mode === "login" && "Login as Admin"}
            {mode === "signup" && "Create Admin Account"}
            {mode === "reset" && "Update Password"}
          </button>
        </form>

        <div className="mt-4 text-center">
          {mode === "login" ? (
            <button
              type="button"
              onClick={() => switchMode("reset")}
              className="text-xs font-semibold text-[#e36414] hover:underline"
            >
              Forgot / Reset Admin Password?
            </button>
          ) : (
            <button
              type="button"
              onClick={() => switchMode("login")}
              className="text-xs font-semibold text-[#0f4c5c] hover:underline"
            >
              Back to Admin Login
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
function AdminPortalView({
  siteSettings,
onSaveSiteSettings,
  isAdminLoggedIn,
  setIsAdminLoggedIn,
  packages,
  setPackages,
  retailers,
  setRetailers,
  bookings,
  setBookings,
  customRequests,
  setCustomRequests,
  customers,
  setCustomers,
  fbConfig,
  setFbConfig,
  syncLog,
  addSyncLog,
  isSyncing,
  onPushAll,
  onPullAll,
  onSyncDoc,
  onDeleteDoc,
  onOpenInvoice,
  showToast
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [tab, setTab] = useState('bookings');
  const [reqFilter, setReqFilter] = useState('All');
  const [builderTarget, setBuilderTarget] = useState(null);

  const [editingPkgId, setEditingPkgId] = useState(null);
  const [pkgForm, setPkgForm] = useState({
    title: '',
    destination: '',
    category: 'Hills',
    duration: '3N / 4D',
    mrp: 10000,
    discountPercent: 10,
    description: '',
    itineraryText: '',
    inclusionsText: '',
    imageUrl: ''
  });
  const [topUpMap, setTopUpMap] = useState({});
  const [commMap, setCommMap] = useState({});

 
    if (!isAdminLoggedIn) {
    return <AdminAuth onSuccess={() => setIsAdminLoggedIn(true)} showToast={showToast} />;
  }
   


  const totalRevenue = (bookings || []).filter((b) => b.status !== 'Cancelled').reduce((s, b) => s + (Number(b.totalAmount) || 0), 0);
  const attentionCount = (customRequests || []).filter((r) => r.status === 'Pending' || r.status === 'Revision Requested').length;
  const filteredRequests = (customRequests || []).filter((r) => reqFilter === 'All' || r.status === reqFilter);
  const formPreview = calcDiscountedPrice(pkgForm.mrp, pkgForm.discountPercent);

  const handleImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 640, 0.65);
      setPkgForm((prev) => ({ ...prev, imageUrl: dataUrl }));
      showToast('Image compressed & attached!', 'success');
    } catch (err) {
      showToast('Could not process image', 'error');
    }
  };

  const handleSavePackage = (e) => {
    e.preventDefault();
    const payload = {
      title: pkgForm.title.trim(),
      destination: pkgForm.destination.trim(),
      category: pkgForm.category,
      duration: pkgForm.duration.trim(),
      mrp: Number(pkgForm.mrp) || 0,
      discountPercent: Math.min(80, Math.max(0, Number(pkgForm.discountPercent) || 0)),
      description: pkgForm.description.trim(),
      itinerary: pkgForm.itineraryText.split('\n').map((s) => s.trim()).filter(Boolean),
      inclusions: pkgForm.inclusionsText.split('\n').map((s) => s.trim()).filter(Boolean),
      imageUrl: pkgForm.imageUrl.trim() || 'https://images.unsplash.com/photo-1506461883276-594a12b11cf3?auto=format&fit=crop&w=900&q=80',
      active: true
    };
    if (editingPkgId) {
      const updatedObj = { id: editingPkgId, ...payload };
      setPackages((prev) => prev.map((p) => (p.id === editingPkgId ? updatedObj : p)));
      onSyncDoc('packages', editingPkgId, updatedObj);
      showToast('Package updated!', 'success');
    } else {
      const newObj = { id: 'pkg-' + Date.now(), ...payload };
      setPackages((prev) => [newObj, ...(prev || [])]);
      onSyncDoc('packages', newObj.id, newObj);
      showToast('Package added!', 'success');
    }
    setEditingPkgId(null);
    setPkgForm({ title: '', destination: '', category: 'Hills', duration: '3N / 4D', mrp: 10000, discountPercent: 10, description: '', itineraryText: '', inclusionsText: '', imageUrl: '' });
  };

  const handleSaveBuilderPlan = (updatedRecord, sendToCustomer, openPdfAfter) => {
    const exists = (customRequests || []).some((r) => r.id === updatedRecord.id);
    if (exists) {
      setCustomRequests((prev) => prev.map((r) => (r.id === updatedRecord.id ? updatedRecord : r)));
    } else {
      setCustomRequests((prev) => [updatedRecord, ...(prev || [])]);
    }
    onSyncDoc('customRequests', updatedRecord.id, updatedRecord);
    showToast(
      sendToCustomer
        ? `Customised plan sent to ${updatedRecord.fullName} (${updatedRecord.requestId})!`
        : `Draft saved for ${updatedRecord.requestId}`,
      'success'
    );
    if (openPdfAfter) {
      const ok = printCustomPlanPdf(updatedRecord);
      if (!ok) showToast('Popup blocked. Please allow popups.', 'error');
    } else {
      setBuilderTarget(null);
    }
  };

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-xs font-bold uppercase tracking-widest text-[#e36414]">Operations Control</span>
          <h1 className="text-3xl font-extrabold text-[#0f4c5c]">URAAN Admin Portal</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('database')}
            className={`px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border ${
              fbConfig.connected
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-slate-100 border-slate-200 text-slate-700'
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${fbConfig.connected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
            <span>{fbConfig.connected ? `Cloud: ${fbConfig.projectId}` : 'Local Storage Mode'}</span>
          </button>
          <button type="button" onClick={() => setIsAdminLoggedIn(false)} className="px-4 py-2 rounded-xl border border-[#e8e2d9] bg-white text-xs font-bold hover:text-red-600">
            Logout Admin
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-[#e8e2d9]">
          <p className="text-[11px] font-bold uppercase text-[#0f4c5c]/60">Total Packages</p>
          <p className="text-2xl font-extrabold mt-1">{packages.length}</p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-[#e8e2d9]">
          <p className="text-[11px] font-bold uppercase text-[#0f4c5c]/60">Total Bookings</p>
          <p className="text-2xl font-extrabold mt-1">{bookings.length}</p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-[#e8e2d9]">
          <p className="text-[11px] font-bold uppercase text-[#0f4c5c]/60">Total Revenue</p>
          <p className="text-2xl font-extrabold text-emerald-700 mt-1">{formatINR(totalRevenue)}</p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-[#e8e2d9]">
          <p className="text-[11px] font-bold uppercase text-[#0f4c5c]/60">Retailers</p>
          <p className="text-2xl font-extrabold mt-1">{retailers.length}</p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-[#e8e2d9]">
          <p className="text-[11px] font-bold uppercase text-[#0f4c5c]/60">Custom Requests</p>
          <p className="text-2xl font-extrabold text-[#e36414] mt-1">
            {customRequests.length}
            {attentionCount > 0 && <span className="ml-2 text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">{attentionCount} new</span>}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#e8e2d9] pb-3">
        {[
          { id: 'bookings', label: `Bookings (${bookings.length})` },
          { id: 'packages', label: `Packages & Discounts (${packages.length})` },
          { id: 'retailers', label: `Retailers (${retailers.length})` },
          { id: 'requests', label: `Custom Requests & Plans (${customRequests.length})`, badge: attentionCount },
          { id: 'database', label: 'Database (Firebase)', dot: fbConfig.connected ? 'green' : 'slate' }
        ,
        { id: 'database', label: 'Database (Firebase)', dot: fbConfig.connected ? 'green' : 'slate' },
{ id: 'brand', label: 'Brand & About' }
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 ${
              tab === t.id ? 'bg-[#0f4c5c] text-white' : 'bg-white border border-[#e8e2d9] text-[#0f4c5c]'
            }`}
          >
            {t.dot && <span className={`w-2 h-2 rounded-full ${t.dot === 'green' ? 'bg-emerald-400' : 'bg-slate-400'}`} />}
            <span>{t.label}</span>
            {t.badge > 0 && <span className="px-1.5 py-0.5 rounded-full bg-[#e36414] text-white text-[10px]">{t.badge}</span>}
          </button>
        ))}
      </div>

      {/* TAB 1: BOOKINGS */}
      {tab === 'bookings' && (
        <div className="bg-white rounded-3xl border border-[#e8e2d9] p-5 overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#e8e2d9] text-[#0f4c5c]/60 uppercase">
                <th className="py-2 pr-3">Code</th>
                <th className="py-2 pr-3">Customer</th>
                <th className="py-2 pr-3">Package</th>
                <th className="py-2 pr-3">Total</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Invoice</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e8e2d9]">
              {bookings.map((b) => (
                <tr key={b.id}>
                  <td className="py-3 pr-3 font-bold text-[#e36414]">{b.bookingCode}</td>
                  <td className="py-3 pr-3">{b.customerName}<br /><span className="text-[10px] text-[#0f4c5c]/60">+91 {b.customerMobile}</span></td>
                  <td className="py-3 pr-3">{b.packageTitle}<br /><span className="text-[10px] text-[#0f4c5c]/60">{b.bookingType || 'Customer'}</span></td>
                  <td className="py-3 pr-3 font-bold">{formatINR(b.totalAmount)}</td>
                  <td className="py-3 pr-3">
                    <select
                      value={b.status}
                      onChange={(e) => {
                        const updated = { ...b, status: e.target.value };
                        setBookings((prev) => prev.map((x) => (x.id === b.id ? updated : x)));
                        onSyncDoc('bookings', updated.id, updated);
                      }}
                      className="px-2 py-1 rounded-lg bg-[#fffaf3] border border-[#e8e2d9] font-bold"
                    >
                      <option>Confirmed</option><option>Pending</option><option>Cancelled</option>
                    </select>
                  </td>
                  <td className="py-3 text-right">
                    <button type="button" onClick={() => onOpenInvoice(b)} className="px-2.5 py-1 rounded-lg bg-[#0f4c5c] text-white font-bold">PDF Invoice</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 2: PACKAGES & DISCOUNTS */}
      {tab === 'packages' && (
        <div className="space-y-6">
          <form onSubmit={handleSavePackage} className="bg-white rounded-3xl border border-[#e8e2d9] p-6 space-y-3 text-xs">
            <h3 className="text-lg font-extrabold text-[#0f4c5c]">{editingPkgId ? 'Edit Package' : 'Add New Package'}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input type="text" required value={pkgForm.title} onChange={(e) => setPkgForm({ ...pkgForm, title: e.target.value })} placeholder="Title" className="px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
              <input type="text" required value={pkgForm.destination} onChange={(e) => setPkgForm({ ...pkgForm, destination: e.target.value })} placeholder="Destination" className="px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
              <select value={pkgForm.category} onChange={(e) => setPkgForm({ ...pkgForm, category: e.target.value })} className="px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]">
                <option>Hills</option><option>Beach</option><option>Heritage</option><option>Spiritual</option>
              </select>
              <input type="text" required value={pkgForm.duration} onChange={(e) => setPkgForm({ ...pkgForm, duration: e.target.value })} placeholder="Duration (3N / 4D)" className="px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
              <input type="number" min={500} required value={pkgForm.mrp} onChange={(e) => setPkgForm({ ...pkgForm, mrp: e.target.value })} placeholder="MRP (₹)" className="px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
              <input type="number" min={0} max={80} value={pkgForm.discountPercent} onChange={(e) => setPkgForm({ ...pkgForm, discountPercent: e.target.value })} placeholder="Discount %" className="px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
              <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 font-bold text-emerald-800">
                Final: {formatINR(formPreview.finalPrice)} (Save {formatINR(formPreview.savingsPerGuest)})
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input type="text" value={pkgForm.imageUrl} onChange={(e) => setPkgForm({ ...pkgForm, imageUrl: e.target.value })} placeholder="Image URL" className="px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
              <input type="file" accept="image/*" onChange={handleImageUpload} className="px-3 py-1.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
            </div>
            <textarea rows={2} value={pkgForm.description} onChange={(e) => setPkgForm({ ...pkgForm, description: e.target.value })} placeholder="Description" className="w-full px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <textarea rows={2} value={pkgForm.itineraryText} onChange={(e) => setPkgForm({ ...pkgForm, itineraryText: e.target.value })} placeholder="Day-by-day highlights (one per line)" className="w-full px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
              <textarea rows={2} value={pkgForm.inclusionsText} onChange={(e) => setPkgForm({ ...pkgForm, inclusionsText: e.target.value })} placeholder="Inclusions (one per line)" className="w-full px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
            </div>
            <button type="submit" className="px-6 py-2.5 rounded-xl bg-[#e36414] text-white font-bold">
              {editingPkgId ? 'Update Package' : '+ Save Package'}
            </button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {packages.map((p) => (
              <div key={p.id} className="bg-white rounded-2xl border border-[#e8e2d9] p-4 flex gap-3 text-xs">
                <div className="w-20 h-20 rounded-xl bg-gradient-to-br from-[#0f4c5c] to-[#e36414] overflow-hidden shrink-0">
                  {p.imageUrl && <img src={p.imageUrl} alt={p.title} onError={(e) => { e.currentTarget.style.display = 'none'; }} className="w-full h-full object-cover" />}
                </div>
                <div className="flex-1 space-y-1.5">
                  <p className="font-bold text-sm text-[#0f4c5c]">{p.title}</p>
                  <p>MRP {formatINR(p.mrp)} • <strong>{p.discountPercent}% OFF</strong></p>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      max={80}
                      value={p.discountPercent}
                      onChange={(e) => {
                        const d = Math.min(80, Math.max(0, Number(e.target.value) || 0));
                        const updated = { ...p, discountPercent: d };
                        setPackages((prev) => prev.map((x) => (x.id === p.id ? updated : x)));
                        onSyncDoc('packages', updated.id, updated);
                      }}
                      className="w-14 px-2 py-1 rounded bg-[#fffaf3] border border-[#e8e2d9]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const updated = { ...p, active: !p.active };
                        setPackages((prev) => prev.map((x) => (x.id === p.id ? updated : x)));
                        onSyncDoc('packages', updated.id, updated);
                      }}
                      className="px-2 py-1 rounded border border-[#e8e2d9] font-bold"
                    >
                      {p.active ? 'Hide' : 'Show'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPkgId(p.id);
                        setPkgForm({
                          title: p.title,
                          destination: p.destination,
                          category: p.category,
                          duration: p.duration,
                          mrp: p.mrp,
                          discountPercent: p.discountPercent,
                          description: p.description || '',
                          itineraryText: (p.itinerary || []).join('\n'),
                          inclusionsText: (p.inclusions || []).join('\n'),
                          imageUrl: p.imageUrl || ''
                        });
                      }}
                      className="px-2 py-1 rounded bg-[#0f4c5c] text-white font-bold"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPackages((prev) => prev.filter((x) => x.id !== p.id));
                        onDeleteDoc('packages', p.id);
                      }}
                      className="px-2 py-1 rounded bg-red-50 text-red-600 font-bold"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: RETAILERS */}
      {tab === 'retailers' && (
        <div className="space-y-3">
          {retailers.map((r) => (
            <div key={r.id} className="bg-white rounded-2xl border border-[#e8e2d9] p-5 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div>
                <h4 className="text-base font-extrabold text-[#0f4c5c]">{r.agency}</h4>
                <p>{r.name} • +91 {r.mobile} • Wallet: <strong>{formatINR(r.walletBalance)}</strong> • Comm: <strong>{r.commissionPercent}%</strong></p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const updated = { ...r, isApproved: !r.isApproved };
                    setRetailers((prev) => prev.map((x) => (x.id === r.id ? updated : x)));
                    onSyncDoc('retailers', updated.id, updated);
                  }}
                  className={`px-3 py-1.5 rounded-lg font-bold ${r.isApproved ? 'bg-red-50 text-red-700' : 'bg-emerald-600 text-white'}`}
                >
                  {r.isApproved ? 'Revoke' : 'Approve'}
                </button>
                <input type="number" value={topUpMap[r.id] || ''} onChange={(e) => setTopUpMap({ ...topUpMap, [r.id]: e.target.value })} placeholder="Top-up ₹" className="w-24 px-2 py-1.5 rounded-lg bg-[#fffaf3] border border-[#e8e2d9]" />
                <button
                  type="button"
                  onClick={() => {
                    const amt = Number(topUpMap[r.id]);
                    if (amt > 0) {
                      const updated = { ...r, walletBalance: r.walletBalance + amt };
                      setRetailers((prev) => prev.map((x) => (x.id === r.id ? updated : x)));
                      onSyncDoc('retailers', updated.id, updated);
                      setTopUpMap({ ...topUpMap, [r.id]: '' });
                      showToast(`Added ${formatINR(amt)}`, 'success');
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#0f4c5c] text-white font-bold"
                >
                  + Wallet
                </button>
                <input type="number" value={commMap[r.id] !== undefined ? commMap[r.id] : r.commissionPercent} onChange={(e) => setCommMap({ ...commMap, [r.id]: e.target.value })} className="w-14 px-2 py-1.5 rounded-lg bg-[#fffaf3] border border-[#e8e2d9]" />
                <button
                  type="button"
                  onClick={() => {
                    const c = Number(commMap[r.id] !== undefined ? commMap[r.id] : r.commissionPercent) || 0;
                    const updated = { ...r, commissionPercent: c };
                    setRetailers((prev) => prev.map((x) => (x.id === r.id ? updated : x)));
                    onSyncDoc('retailers', updated.id, updated);
                    showToast(`Commission set to ${c}%`, 'success');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#e36414] text-white font-bold"
                >
                  Set %
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 4: CUSTOM REQUESTS & PLANS */}
      {tab === 'requests' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {['All', 'Pending', 'Revision Requested', 'Plan Sent', 'Confirmed', 'Closed'].map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setReqFilter(f)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-bold ${
                    reqFilter === f ? 'bg-[#0f4c5c] text-white' : 'bg-white border border-[#e8e2d9] text-[#0f4c5c]'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setBuilderTarget('new')}
              className="px-4 py-2.5 rounded-xl bg-[#e36414] hover:bg-[#c8550e] text-white text-xs font-extrabold shadow"
            >
              + Create Custom Plan Proposal
            </button>
          </div>

          {filteredRequests.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#e8e2d9] p-10 text-center text-xs text-[#0f4c5c]/60">
              No requests match this filter.
            </div>
          ) : (
            filteredRequests.map((req) => (
              <div key={req.id} className="bg-white rounded-3xl border border-[#e8e2d9] p-5 space-y-3 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#e8e2d9] pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-extrabold text-[#e36414]">{req.requestId}</span>
                      <StatusBadge status={req.status} />
                      <span className="text-[11px] text-[#0f4c5c]/60">{req.createdAt}</span>
                    </div>
                    <h3 className="text-base font-extrabold text-[#0f4c5c] mt-1">
                      {req.pickupCity} → {req.destinations}
                    </h3>
                    <p className="text-[#0f4c5c]/80 mt-0.5">
                      <strong>{req.fullName}</strong> •{' '}
                      <a href={`tel:+91${req.mobile}`} className="underline font-bold text-[#0f4c5c]">+91 {req.mobile}</a>{' '}
                      •{' '}
                      <a href={`https://wa.me/91${req.mobile}`} target="_blank" rel="noreferrer" className="underline font-bold text-emerald-700">WhatsApp</a>
                    </p>
                  </div>
                  <select
                    value={req.status}
                    onChange={(e) => {
                      const updated = { ...req, status: e.target.value };
                      setCustomRequests((prev) => prev.map((x) => (x.id === req.id ? updated : x)));
                      onSyncDoc('customRequests', updated.id, updated);
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9] font-bold"
                  >
                    <option>Pending</option><option>Reviewed</option><option>Plan Sent</option><option>Revision Requested</option><option>Confirmed</option><option>Closed</option>
                  </select>
                </div>

                {req.customerFeedback && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950">
                    <span className="font-extrabold uppercase text-[10px]">Customer Revision Request:</span>{' '}
                    {req.customerFeedback}
                  </div>
                )}

                <p className="text-[#0f4c5c]/80">
                  Dates: <strong>{req.startDate} to {req.endDate || 'TBD'}</strong> ({req.durationLabel}) • {req.adults} Adult(s), {req.children} Child • Budget: <strong>{formatINR(req.budgetAmount)}</strong>
                </p>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setBuilderTarget(req)}
                    className="px-3.5 py-2 rounded-xl bg-[#e36414] hover:bg-[#c8550e] text-white font-bold"
                  >
                    {req.customPlan ? 'Edit Customised Plan' : 'Build & Send Custom Plan'}
                  </button>
                  {req.customPlan && (
                    <button
                      type="button"
                      onClick={() => {
                        const ok = printCustomPlanPdf(req);
                        if (!ok) showToast('Popup blocked. Please allow popups.', 'error');
                      }}
                      className="px-3.5 py-2 rounded-xl bg-[#0f4c5c] text-white font-bold"
                    >
                      Print PDF Proposal
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setCustomRequests((prev) => prev.filter((x) => x.id !== req.id));
                      onDeleteDoc('customRequests', req.id);
                    }}
                    className="px-3.5 py-2 rounded-xl bg-red-50 text-red-700 font-bold"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 5: DATABASE (FIREBASE FIRESTORE REST SYNC) */}
      {tab === 'database' && (
        <AdminDatabaseTab
          fbConfig={fbConfig}
          setFbConfig={setFbConfig}
          packages={packages}
          customers={customers}
          bookings={bookings}
          retailers={retailers}
          customRequests={customRequests}
          setPackages={setPackages}
          setCustomers={setCustomers}
          setBookings={setBookings}
          setRetailers={setRetailers}
          setCustomRequests={setCustomRequests}
          syncLog={syncLog}
          addSyncLog={addSyncLog}
          isSyncing={isSyncing}
          onPushAll={onPushAll}
          onPullAll={onPullAll}
          showToast={showToast}
        />
      )}
{tab === 'brand' && (
  <AdminBrandAboutTab settings={siteSettings} onSave={onSaveSiteSettings} />
)}
      {/* CUSTOMISED PLAN BUILDER MODAL */}
      {builderTarget && (
        <AdminPlanBuilderModal
          target={builderTarget}
          onClose={() => setBuilderTarget(null)}
          onSave={handleSaveBuilderPlan}
        />
      )}
    </section>
  );
}

// ============================================================================
// ADMIN CUSTOMISED TOUR PLAN BUILDER MODAL
// ============================================================================
function AdminPlanBuilderModal({ target, onClose, onSave }) {
  const isNew = target === 'new';
  const existing = isNew ? null : target;
  const existingPlan = existing && existing.customPlan ? existing.customPlan : null;

  const [fullName, setFullName] = useState(existing ? existing.fullName : '');
  const [mobile, setMobile] = useState(existing ? existing.mobile : '');
  const [planTitle, setPlanTitle] = useState(existingPlan ? existingPlan.planTitle : existing ? `${existing.destinations} Custom Tour` : '');
  const [destinations, setDestinations] = useState(existingPlan ? existingPlan.destinations : existing ? existing.destinations : '');
  const [pickupDrop, setPickupDrop] = useState(existingPlan ? existingPlan.pickupDrop : existing ? existing.pickupCity : 'Kolkata');
  const [startDate, setStartDate] = useState(existingPlan ? existingPlan.startDate : existing ? existing.startDate : getTodayDate(10));
  const [endDate, setEndDate] = useState(existingPlan ? existingPlan.endDate : existing ? existing.endDate : getTodayDate(14));
  const [hotelDetails, setHotelDetails] = useState(existingPlan ? existingPlan.hotelDetails : existing ? existing.hotelCategory : '3-Star Deluxe');
  const [transportDetails, setTransportDetails] = useState(existingPlan ? existingPlan.transportDetails : existing ? existing.transport : 'Private SUV / Innova');
  const [mealPlan, setMealPlan] = useState(existingPlan ? existingPlan.mealPlan : existing ? existing.mealPlan : 'Breakfast & Dinner (MAP)');
  const [baseCost, setBaseCost] = useState(existingPlan ? existingPlan.baseCost : existing && existing.budgetAmount ? existing.budgetAmount : 35000);
  const [discountValue, setDiscountValue] = useState(existingPlan ? existingPlan.discountValue : 10);
  const [adminReply, setAdminReply] = useState(existing ? existing.adminReply || '' : '');
  const [inclusionsText, setInclusionsText] = useState(
    existingPlan && Array.isArray(existingPlan.inclusions)
      ? existingPlan.inclusions.join('\n')
      : 'Accommodation in selected hotels\nDaily Breakfast & Dinner\nPrivate AC Vehicle for Sightseeing'
  );
  const [exclusionsText, setExclusionsText] = useState(
    existingPlan && Array.isArray(existingPlan.exclusions)
      ? existingPlan.exclusions.join('\n')
      : 'Airfare / Train Tickets\nPersonal Expenses & Entry Fees'
  );
  const [itinerary, setItinerary] = useState(
    existingPlan && Array.isArray(existingPlan.itinerary) && existingPlan.itinerary.length > 0
      ? existingPlan.itinerary
      : [
          { day: 1, title: 'Arrival & Hotel Check-in', details: 'Pickup and transfer to hotel. Evening at leisure.', stay: 'Selected Hotel', meals: 'Dinner' },
          { day: 2, title: 'Local Sightseeing Tour', details: 'Guided full-day exploration of key attractions.', stay: 'Selected Hotel', meals: 'Breakfast & Dinner' }
        ]
  );

  const pricing = calcPlanPricing(baseCost, 'percent', discountValue, 5);
  const dn = calcDaysNights(startDate, endDate);

  const buildRecord = (statusOverride) => {
    const reqId = existing ? existing.requestId : generateRequestId();
    const id = existing ? existing.id : 'req-' + Date.now();
    return {
      id,
      requestId: reqId,
      source: existing ? existing.source || 'Customer Request' : 'Admin Proposal',
      fullName: fullName.trim() || 'Guest',
      mobile: mobile.replace(/\D/g, ''),
      pickupCity: pickupDrop.trim(),
      destinations: destinations.trim(),
      startDate,
      endDate,
      durationLabel: dn ? dn.label : 'Custom',
      adults: existing ? existing.adults || 2 : 2,
      children: existing ? existing.children || 0 : 0,
      budgetAmount: pricing.grandTotal,
      hotelCategory: hotelDetails,
      transport: transportDetails,
      mealPlan,
      details: existing ? existing.details || '' : '',
      status: statusOverride,
      customerFeedback: existing ? existing.customerFeedback || '' : '',
      adminQuote: pricing.grandTotal,
      adminReply: adminReply.trim(),
      bookingCode: existing ? existing.bookingCode || null : null,
      createdAt: existing ? existing.createdAt : getTodayDate(),
      customPlan: {
        planTitle: planTitle.trim() || destinations.trim(),
        destinations: destinations.trim(),
        pickupDrop: pickupDrop.trim(),
        startDate,
        endDate,
        adults: existing ? existing.adults || 2 : 2,
        children: existing ? existing.children || 0 : 0,
        hotelDetails: hotelDetails.trim(),
        transportDetails: transportDetails.trim(),
        mealPlan,
        validTill: getTodayDate(7),
        advanceNote: '25% advance to confirm booking',
        baseCost: Number(baseCost) || 0,
        discountType: 'percent',
        discountValue: Number(discountValue) || 0,
        gstRate: 5,
        inclusions: inclusionsText.split('\n').map((s) => s.trim()).filter(Boolean),
        exclusions: exclusionsText.split('\n').map((s) => s.trim()).filter(Boolean),
        itinerary
      }
    };
  };

  return (
    <div className="fixed inset-0 z-[80] bg-[#0f4c5c]/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-4xl w-full max-h-[92vh] overflow-y-auto shadow-2xl relative p-6 space-y-4 text-xs">
        <button type="button" onClick={onClose} className="absolute top-4 right-4 w-9 h-9 rounded-full bg-[#fffaf3] hover:bg-[#e36414] hover:text-white flex items-center justify-center">
          <IconClose />
        </button>

        <h2 className="text-2xl font-extrabold text-[#0f4c5c] pr-10">
          {isNew ? 'Create Custom Plan Proposal' : `Build Custom Plan — ${existing.requestId}`}
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Customer Name" className="px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
          <input type="tel" maxLength={10} value={mobile} onChange={(e) => setMobile(e.target.value.replace(/\D/g, ''))} placeholder="10-Digit Mobile" className="px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
          <input type="text" value={planTitle} onChange={(e) => setPlanTitle(e.target.value)} placeholder="Proposal Title" className="px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
          <input type="text" value={destinations} onChange={(e) => setDestinations(e.target.value)} placeholder="Destinations" className="px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input type="text" value={pickupDrop} onChange={(e) => setPickupDrop(e.target.value)} placeholder="Pickup / Drop" className="px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
          <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input type="text" value={hotelDetails} onChange={(e) => setHotelDetails(e.target.value)} placeholder="Hotel Details" className="px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
          <input type="text" value={transportDetails} onChange={(e) => setTransportDetails(e.target.value)} placeholder="Transport Details" className="px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
          <input type="text" value={mealPlan} onChange={(e) => setMealPlan(e.target.value)} placeholder="Meal Plan" className="px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
        </div>

        {/* Day-by-Day Editor */}
        <div className="space-y-2">
          <div className="flex justify-between items-center">
            <h3 className="font-bold text-sm text-[#0f4c5c]">Day-by-Day Itinerary</h3>
            <button
              type="button"
              onClick={() => setItinerary((prev) => [...prev, { day: prev.length + 1, title: '', details: '', stay: '', meals: 'Breakfast & Dinner' }])}
              className="px-3 py-1 rounded-lg bg-[#0f4c5c] text-white font-bold"
            >
              + Add Day
            </button>
          </div>
          {itinerary.map((d, idx) => (
            <div key={idx} className="p-3 rounded-xl bg-[#fffaf3] border border-[#e8e2d9] grid grid-cols-1 sm:grid-cols-12 gap-2">
              <div className="sm:col-span-1 font-extrabold text-[#e36414] flex items-center">D{d.day}</div>
              <input
                type="text"
                value={d.title}
                onChange={(e) => setItinerary((prev) => prev.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)))}
                placeholder="Day title"
                className="sm:col-span-5 px-2.5 py-1.5 rounded-lg bg-white border border-[#e8e2d9]"
              />
              <input
                type="text"
                value={d.stay}
                onChange={(e) => setItinerary((prev) => prev.map((x, i) => (i === idx ? { ...x, stay: e.target.value } : x)))}
                placeholder="Hotel / Stay"
                className="sm:col-span-3 px-2.5 py-1.5 rounded-lg bg-white border border-[#e8e2d9]"
              />
              <input
                type="text"
                value={d.meals}
                onChange={(e) => setItinerary((prev) => prev.map((x, i) => (i === idx ? { ...x, meals: e.target.value } : x)))}
                placeholder="Meals"
                className="sm:col-span-3 px-2.5 py-1.5 rounded-lg bg-white border border-[#e8e2d9]"
              />
              <textarea
                rows={2}
                value={d.details}
                onChange={(e) => setItinerary((prev) => prev.map((x, i) => (i === idx ? { ...x, details: e.target.value } : x)))}
                placeholder="Sightseeing & activity details..."
                className="sm:col-span-12 px-2.5 py-1.5 rounded-lg bg-white border border-[#e8e2d9]"
              />
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <textarea rows={3} value={inclusionsText} onChange={(e) => setInclusionsText(e.target.value)} placeholder="Inclusions (one per line)" className="px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
          <textarea rows={3} value={exclusionsText} onChange={(e) => setExclusionsText(e.target.value)} placeholder="Exclusions (one per line)" className="px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
        </div>

        {/* Quotation */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center p-4 rounded-2xl bg-[#fffaf3] border border-[#e8e2d9]">
          <div>
            <label className="block font-bold mb-1">Base Quote (₹)</label>
            <input type="number" value={baseCost} onChange={(e) => setBaseCost(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-[#e8e2d9]" />
          </div>
          <div>
            <label className="block font-bold mb-1">Discount (%)</label>
            <input type="number" min={0} max={80} value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-[#e8e2d9]" />
          </div>
          <div className="text-right">
            <p className="text-[10px] uppercase font-bold text-[#0f4c5c]/60">Final Total (incl. 5% GST)</p>
            <p className="text-xl font-extrabold text-[#e36414]">{formatINR(pricing.grandTotal)}</p>
          </div>
        </div>

        <textarea rows={2} value={adminReply} onChange={(e) => setAdminReply(e.target.value)} placeholder="Personal note to customer..." className="w-full px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />

        <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-[#e8e2d9]">
          <button type="button" onClick={() => onSave(buildRecord('Reviewed'), false, false)} className="px-4 py-2.5 rounded-xl border border-[#e8e2d9] font-bold">
            Save Draft
          </button>
          <button type="button" onClick={() => onSave(buildRecord('Plan Sent'), true, true)} className="px-4 py-2.5 rounded-xl bg-[#0f4c5c] text-white font-bold">
            Print / Download PDF Proposal
          </button>
          <button type="button" onClick={() => onSave(buildRecord('Plan Sent'), true, false)} className="px-5 py-2.5 rounded-xl bg-[#e36414] text-white font-extrabold shadow">
            Save &amp; Send Plan to Customer
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// ADMIN DATABASE (FIREBASE CLOUD FIRESTORE REST) TAB
// ============================================================================

function AdminDatabaseTab({
  fbConfig,
  setFbConfig,
  packages,
  customers,
  bookings,
  retailers,
  customRequests,
  setPackages,
  setCustomers,
  setBookings,
  setRetailers,
  setCustomRequests,
  syncLog,
  addSyncLog,
  isSyncing,
  onPushAll,
  onPullAll,
  showToast
}) {
  const [pasteText, setPasteText] = useState('');
  const [form, setForm] = useState({
    apiKey: fbConfig.apiKey || '',
    projectId: fbConfig.projectId || '',
    authDomain: fbConfig.authDomain || '',
    storageBucket: fbConfig.storageBucket || '',
    messagingSenderId: fbConfig.messagingSenderId || '',
    appId: fbConfig.appId || '',
    autoSync: fbConfig.autoSync !== false,
    pollSeconds: fbConfig.pollSeconds || 0
  });
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [showGuide, setShowGuide] = useState(false);

  const handleAutoFill = () => {
    const parsed = parseFirebaseConfigInput(pasteText);
    if (!parsed) {
      showToast('Could not detect apiKey or projectId in pasted text.', 'error');
      return;
    }
    setForm((prev) => ({
      ...prev,
      apiKey: parsed.apiKey || prev.apiKey,
      projectId: parsed.projectId || prev.projectId,
      authDomain: parsed.authDomain || prev.authDomain,
      storageBucket: parsed.storageBucket || prev.storageBucket,
      messagingSenderId: parsed.messagingSenderId || prev.messagingSenderId,
      appId: parsed.appId || prev.appId
    }));
    showToast('Firebase config fields auto-filled!', 'success');
  };

  const handleSaveAndTest = async (e) => {
    e.preventDefault();
    const candidate = {
      ...fbConfig,
      ...form,
      apiKey: form.apiKey.trim(),
      projectId: form.projectId.trim(),
      authDomain: form.authDomain.trim(),
      storageBucket: form.storageBucket.trim(),
      messagingSenderId: form.messagingSenderId.trim(),
      appId: form.appId.trim()
    };
    setTesting(true);
    setTestResult(null);
    const result = await firestoreTestConnection(candidate);
    setTesting(false);
    setTestResult(result);
    if (result.ok) {
      setFbConfig({ ...candidate, connected: true, connectedAt: new Date().toISOString() });
      addSyncLog(result.message, 'success');
      showToast('Connected to Firebase Cloud Firestore!', 'success');
    } else {
      setFbConfig({ ...candidate, connected: false });
      addSyncLog(result.message, 'error');
      showToast(result.message, 'error');
    }
  };

  const handleDisconnect = () => {
    setFbConfig((prev) => ({ ...prev, connected: false }));
    setTestResult(null);
    addSyncLog('Disconnected from Firestore (Local Mode active)', 'info');
    showToast('Switched back to Local Storage Mode', 'info');
  };

  const handleExportBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      packages,
      customers,
      bookings,
      retailers,
      customRequests
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `uraan-backup-${getTodayDate()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    addSyncLog('Exported full JSON backup', 'success');
    showToast('Backup JSON downloaded!', 'success');
  };

  const handleImportBackup = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const json = JSON.parse(reader.result);
        if (Array.isArray(json.packages)) setPackages(json.packages);
        if (Array.isArray(json.customers)) setCustomers(json.customers);
        if (Array.isArray(json.bookings)) setBookings(json.bookings);
        if (Array.isArray(json.retailers)) setRetailers(json.retailers);
        if (Array.isArray(json.customRequests)) setCustomRequests(json.customRequests);
        addSyncLog(`Imported backup: ${file.name}`, 'success');
        showToast('Backup restored to Local Storage!', 'success');
      } catch (err) {
        showToast('Invalid JSON backup file.', 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const rulesSnippet = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if true;
    }
  }
}`;

  const firebaseJsSnippet = `import { initializeApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: "${form.apiKey || 'YOUR_API_KEY'}",
  projectId: "${form.projectId || 'YOUR_PROJECT_ID'}",
  authDomain: "${form.authDomain || 'YOUR_PROJECT.firebaseapp.com'}",
  storageBucket: "${form.storageBucket || 'YOUR_PROJECT.appspot.com'}",
  messagingSenderId: "${form.messagingSenderId || 'YOUR_SENDER_ID'}",
  appId: "${form.appId || 'YOUR_APP_ID'}"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);`;

  return (
    <div className="space-y-6 text-xs">
      <div className={`rounded-3xl border p-6 shadow-sm ${fbConfig.connected ? 'bg-emerald-50 border-emerald-200' : 'bg-white border-[#e8e2d9]'}`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-bold bg-white border border-[#e8e2d9]">
              <span className={`w-2.5 h-2.5 rounded-full ${fbConfig.connected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
              <span>{fbConfig.connected ? `Connected to Cloud Firestore (${fbConfig.projectId})` : 'Local Storage Mode (Default Fallback)'}</span>
            </div>
            <p className="text-[#0f4c5c]/75 mt-2">
              Last Synced:{' '}
              <strong>{fbConfig.lastSyncedAt ? new Date(fbConfig.lastSyncedAt).toLocaleString('en-IN') : 'Not synced yet'}</strong>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!fbConfig.connected || isSyncing} onClick={() => onPushAll()} className="px-4 py-2 rounded-xl bg-[#0f4c5c] text-white font-bold disabled:opacity-45">
              {isSyncing ? 'Syncing...' : 'Push Local → Cloud'}
            </button>
            <button type="button" disabled={!fbConfig.connected || isSyncing} onClick={() => onPullAll()} className="px-4 py-2 rounded-xl bg-[#e36414] text-white font-bold disabled:opacity-45">
              Pull Cloud → Local
            </button>
            {fbConfig.connected && (
              <button type="button" onClick={handleDisconnect} className="px-4 py-2 rounded-xl bg-white border border-red-300 text-red-700 font-bold">
                Disconnect
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form onSubmit={handleSaveAndTest} className="lg:col-span-7 bg-white rounded-3xl border border-[#e8e2d9] p-6 space-y-4">
          <h3 className="text-lg font-extrabold text-[#0f4c5c]">Firebase Configuration (REST API)</h3>

          <div className="p-3.5 rounded-2xl bg-[#fffaf3] border border-[#e8e2d9] space-y-2">
            <div className="flex justify-between items-center">
              <label className="font-bold text-[#0f4c5c]">Smart Paste: Paste firebaseConfig (JS or JSON)</label>
              <button type="button" onClick={handleAutoFill} className="px-3 py-1 rounded-lg bg-[#0f4c5c] text-white font-bold text-[11px]">
                Auto-Fill Fields
              </button>
            </div>
            <textarea
              rows={3}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={`const firebaseConfig = { apiKey: "...", projectId: "..." };`}
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#e8e2d9] font-mono text-[11px]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold mb-1">API Key *</label>
              <input type="text" required value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} placeholder="AIzaSy..." className="w-full px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
            </div>
            <div>
              <label className="block font-bold mb-1">Project ID *</label>
              <input type="text" required value={form.projectId} onChange={(e) => setForm({ ...form, projectId: e.target.value })} placeholder="uraan-travels-123" className="w-full px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
            </div>
            <div>
              <label className="block font-bold mb-1">Auth Domain</label>
              <input type="text" value={form.authDomain} onChange={(e) => setForm({ ...form, authDomain: e.target.value })} placeholder="uraan-travels.firebaseapp.com" className="w-full px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
            </div>
            <div>
              <label className="block font-bold mb-1">Storage Bucket</label>
              <input type="text" value={form.storageBucket} onChange={(e) => setForm({ ...form, storageBucket: e.target.value })} placeholder="uraan-travels.appspot.com" className="w-full px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
            </div>
            <div>
              <label className="block font-bold mb-1">App ID</label>
              <input type="text" value={form.appId} onChange={(e) => setForm({ ...form, appId: e.target.value })} placeholder="1:123:web:abc" className="w-full px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9]" />
            </div>
            <div>
              <label className="block font-bold mb-1">Auto-Refresh Poll</label>
              <select value={form.pollSeconds} onChange={(e) => setForm({ ...form, pollSeconds: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9] font-bold">
                <option value={0}>Off</option>
                <option value={15}>Every 15s</option>
                <option value={30}>Every 30s</option>
                <option value={60}>Every 60s</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 font-bold text-[#0f4c5c] cursor-pointer">
            <input type="checkbox" checked={form.autoSync} onChange={(e) => setForm({ ...form, autoSync: e.target.checked })} className="w-4 h-4 accent-[#e36414]" />
            Auto-sync every create/edit/delete to Firestore when connected
          </label>

          {testResult && (
            <div className={`p-3 rounded-xl border font-semibold ${testResult.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-700'}`}>
              {testResult.message}
            </div>
          )}

          <button type="submit" disabled={testing} className="w-full py-3 rounded-xl bg-[#e36414] hover:bg-[#c8550e] text-white font-extrabold text-sm shadow">
            {testing ? 'Testing Connection...' : 'Save & Test Connection'}
          </button>
        </form>

        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white rounded-3xl border border-[#e8e2d9] p-6 space-y-3">
            <h3 className="text-base font-extrabold text-[#0f4c5c]">JSON Backup &amp; Restore</h3>
            <p className="text-[#0f4c5c]/70">Export a full snapshot of all 5 collections or restore from a `.json` file.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={handleExportBackup} className="px-4 py-2 rounded-xl bg-[#0f4c5c] text-white font-bold">
                Export Backup (.json)
              </button>
              <label className="px-4 py-2 rounded-xl bg-[#fffaf3] border border-[#e8e2d9] font-bold cursor-pointer hover:border-[#e36414]">
                Import Backup (.json)
                <input type="file" accept=".json,application/json" onChange={handleImportBackup} className="hidden" />
              </label>
            </div>
          </div>

          <div className="bg-white rounded-3xl border border-[#e8e2d9] p-6 space-y-3">
            <h3 className="text-base font-extrabold text-[#0f4c5c]">Recent Sync Log</h3>
            {syncLog.length === 0 ? (
              <p className="text-[#0f4c5c]/55">No sync activity yet.</p>
            ) : (
              <ul className="space-y-2 max-h-56 overflow-y-auto">
                {syncLog.map((entry) => (
                  <li key={entry.id} className="p-2.5 rounded-xl bg-[#fffaf3] border border-[#e8e2d9] flex justify-between gap-2">
                    <span className={entry.type === 'error' ? 'text-red-700 font-semibold' : entry.type === 'success' ? 'text-emerald-800 font-semibold' : 'text-[#0f4c5c]'}>
                      {entry.msg}
                    </span>
                    <span className="text-[10px] text-[#0f4c5c]/55 shrink-0">{entry.time}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      <div className="bg-white rounded-3xl border border-[#e8e2d9] p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-extrabold text-[#0f4c5c]">Quick Firebase Setup Guide &amp; Snippets</h3>
          <button type="button" onClick={() => setShowGuide((v) => !v)} className="px-3 py-1.5 rounded-lg bg-[#fffaf3] border border-[#e8e2d9] font-bold">
            {showGuide ? 'Hide Guide' : 'Show Guide'}
          </button>
        </div>

        {showGuide && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="flex justify-between items-center">
                <span className="font-bold">firestore.rules</span>
                <button type="button" onClick={() => { navigator.clipboard?.writeText(rulesSnippet); showToast('Copied firestore.rules', 'success'); }} className="text-[#e36414] font-bold">Copy</button>
              </div>
              <pre className="p-3 rounded-xl bg-[#0c3642] text-white/90 text-[11px] overflow-x-auto">{rulesSnippet}</pre>
            </div>
            <div className="space-y-1.5">
              <div className="flex justify-between items-center">
                <span className="font-bold">src/firebase.js</span>
                <button type="button" onClick={() => { navigator.clipboard?.writeText(firebaseJsSnippet); showToast('Copied src/firebase.js', 'success'); }} className="text-[#e36414] font-bold">Copy</button>
              </div>
              <pre className="p-3 rounded-xl bg-[#0c3642] text-white/90 text-[11px] overflow-x-auto">{firebaseJsSnippet}</pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}