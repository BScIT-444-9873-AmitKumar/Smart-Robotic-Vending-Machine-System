/* =================================================
   CONFIG — loaded from DB via /settings on start
   ================================================= */
let SERVER_IP   = localStorage.getItem("piIp")   || "192.168.43.170";
let SERVER_PORT = localStorage.getItem("piPort")  || "5000";
let ADMIN_PIN   = localStorage.getItem("adminPin") || "1234";
let ADMIN_ID    = 1;   // set after login

const API = () => `http://${SERVER_IP}:${SERVER_PORT}`;

/* =================================================
   PRODUCT + CART STATE
   ================================================= */
let products = JSON.parse(localStorage.getItem("products")) || [
  { id:1, name:"OREO",        price:10, stock:5, img:"images/kitA.png" },
  { id:2, name:"Lays",        price:5,  stock:5, img:"images/kitB.png" },
  { id:3, name:"Energy Bar",  price:10, stock:5, img:"images/kitC.png" },
  { id:4, name:"Munch Nuts",  price:10, stock:5, img:"images/kitD.png" },
  { id:5, name:"Tedhe Medhe", price:5,  stock:5, img:"images/kitE.png" }
];

let cartData = {};

/* =================================================
   SALES REPORT DATA (localStorage fallback)
   ================================================= */
let salesReport = JSON.parse(localStorage.getItem("salesReport")) || {
  totalRevenue:0, transactionCount:0, itemsSold:0,
  todayRevenue:0, todayDate: new Date().toDateString(),
  productStats:{}, transactions:[]
};

if (salesReport.todayDate !== new Date().toDateString()) {
  salesReport.todayRevenue = 0;
  salesReport.todayDate = new Date().toDateString();
  saveLocalReport();
}

function saveLocalReport() {
  localStorage.setItem("salesReport", JSON.stringify(salesReport));
}

/* =================================================
   AD SLIDESHOW
   ================================================= */
const adImages = ["images/ad1.png","images/ad2.png","images/AD3.png","images/ad4.png"];
let adIdx = 0;
setInterval(() => {
  adIdx = (adIdx + 1) % adImages.length;
  const el = document.getElementById("adImage");
  if (el) { el.style.opacity = 0; setTimeout(() => { el.src = adImages[adIdx]; el.style.opacity = 1; }, 400); }
}, 4000);

/* =================================================
   DB HELPERS — try API, fall back to localStorage
   ================================================= */
async function apiGet(path) {
  const res = await fetch(API() + path, { signal: AbortSignal.timeout(3000) });
  return res.json();
}

async function apiPost(path, body) {
  const res = await fetch(API() + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(4000)
  });
  return res.json();
}

/* =================================================
   LOAD PRODUCTS FROM DB (with localStorage fallback)
   ================================================= */
async function loadProducts() {
  try {
    const data = await apiGet("/products");
    if (data.success && data.products.length > 0) {
      products = data.products.map(p => ({
        id: p.id, name: p.name, price: parseFloat(p.price),
        stock: p.stock, img: p.img || p.image_path
      }));
      localStorage.setItem("products", JSON.stringify(products));
    }
  } catch(e) {
    console.warn("DB offline, using localStorage products:", e.message);
  }
  render();
}

/* =================================================
   RENDER PRODUCTS
   ================================================= */
function render() {
  const box = document.getElementById("products");
  box.innerHTML = "";

  products.forEach(p => {
    const q        = cartData[p.id] || 0;
    const disabled = p.stock === 0 ? "disabled" : "";
    const outTxt   = p.stock === 0 ? "OUT OF STOCK" : `Stock: ${p.stock}`;
    const outColor = p.stock === 0 ? "color:#dc3545" : "";

    box.innerHTML += `
      <div class="card">
        <img src="${p.img}" alt="${p.name}">
        <div style="flex:1;min-width:0">
          <h3>${p.name}</h3>
          <div class="price-text">&#8377;${p.price}</div>
          <div class="stock-text" style="${outColor}">${outTxt}</div>
        </div>
        <div class="qty">
          <button onclick="removeItem(${p.id})">&#8722;</button>
          <span>${q}</span>
          <button onclick="addItem(${p.id})" ${disabled}>+</button>
        </div>
      </div>`;
  });

  localStorage.setItem("products", JSON.stringify(products));
  updateCart();
}

/* =================================================
   ADD / REMOVE
   ================================================= */
function addItem(id) {
  const p = products.find(x => x.id === id);
  if (p.stock === 0) return showPopup("Out of Stock", "#dc3545");
  p.stock--;
  cartData[id] = (cartData[id] || 0) + 1;
  render();
}

function removeItem(id) {
  if (!cartData[id]) return;
  products.find(x => x.id === id).stock++;
  cartData[id]--;
  if (cartData[id] === 0) delete cartData[id];
  render();
}

/* =================================================
   CART
   ================================================= */
function updateCart() {
  let totalQty = 0, totalPrice = 0;
  const c = document.getElementById("cartItems");
  c.innerHTML = "";

  for (let id in cartData) {
    const p         = products.find(x => x.id == id);
    const qty       = cartData[id];
    const itemTotal = p.price * qty;
    totalQty   += qty;
    totalPrice += itemTotal;

    c.innerHTML += `
      <div class="cart-item">
        <img src="${p.img}" alt="${p.name}">
        <b>${p.name}</b>
        <div class="qty">
          <button onclick="removeItem(${p.id})">&#8722;</button>
          <span>${qty}</span>
          <button onclick="addItem(${p.id})">+</button>
        </div>
        <div class="item-price">&#8377;${itemTotal}</div>
      </div>`;
  }

  document.getElementById("cartCount").innerText   = totalQty;
  document.getElementById("quickCount").innerText  = totalQty;
  document.getElementById("totalAmount").innerText = totalPrice;
  document.getElementById("cartTotal").innerText   = totalPrice;
  document.getElementById("buyBtn").disabled       = (totalQty === 0);
}

function toggleCart() {
  const cb = document.getElementById("cartBox");
  cb.style.display = (cb.style.display === "flex") ? "none" : "flex";
}

/* =================================================
   CHECKOUT
   ================================================= */
function checkout() {
  const total = document.getElementById("totalAmount").innerText;
  document.getElementById("paymentText").innerText = "Please Pay \u20B9" + total;
  document.getElementById("payment").style.display = "flex";
  const db = document.getElementById("doneBtn");
  db.disabled = true;
  setTimeout(() => db.disabled = false, 3000);
}

/* =================================================
   PAYMENT DONE — saves to MySQL + fallback
   ================================================= */
async function paymentDone() {
  showPopup("Processing...", "#ffc107");
  const total = parseInt(document.getElementById("totalAmount").innerText) || 0;

  // 1. Try MySQL via API
  let dbSaved = false;
  try {
    const res = await apiPost("/dispense", {
      cart: cartData,
      payment_method: "qr"
    });
    if (res.success) { dbSaved = true; }
  } catch (e) {
    console.warn("API offline:", e.message);
  }

  // 2. Always save locally (offline safety)
  recordLocalSale(total);

  showPopup(dbSaved ? "Product Dispensed ✓" : "Product Dispensed (Offline)", "#28a745");

  document.getElementById("payment").style.display = "none";
  document.getElementById("thankYouScreen").style.display = "flex";

  cartData = {};
  await loadProducts();  // Refresh stock from DB

  setTimeout(() => {
    document.getElementById("thankYouScreen").style.display = "none";
    document.getElementById("cartBox").style.display        = "none";
  }, 3000);
}

function cancelPay() {
  document.getElementById("payment").style.display = "none";
  showPopup("Payment Cancelled", "#dc3545");
}

/* =================================================
   LOCAL SALE RECORD (localStorage backup)
   ================================================= */
function recordLocalSale(total) {
  salesReport.totalRevenue    += total;
  salesReport.transactionCount++;
  salesReport.todayRevenue    += total;
  const items = [];
  for (let id in cartData) {
    const p   = products.find(x => x.id == id);
    const qty = cartData[id];
    salesReport.itemsSold += qty;
    if (!salesReport.productStats[id]) salesReport.productStats[id] = { qtySold:0, revenue:0 };
    salesReport.productStats[id].qtySold  += qty;
    salesReport.productStats[id].revenue  += p.price * qty;
    items.push(`${p.name} x${qty}`);
  }
  salesReport.transactions.unshift({
    time:  new Date().toLocaleString(),
    items: items.join(", "),
    total: total
  });
  if (salesReport.transactions.length > 50) salesReport.transactions = salesReport.transactions.slice(0, 50);
  saveLocalReport();
}

/* =================================================
   ADMIN PANEL
   ================================================= */
function openAdmin() {
  document.getElementById("userUI").style.display    = "none";
  document.getElementById("adminUI").style.display   = "flex";
  document.getElementById("loginBox").style.display  = "block";
  document.getElementById("forgotBox").style.display = "none";
  document.getElementById("adminDashboard").style.display = "none";
  document.getElementById("adminPin").value = "";
}

function closeAdmin() {
  document.getElementById("adminUI").style.display = "none";
  document.getElementById("userUI").style.display  = "flex";
}

async function loginAdmin() {
  const pin = document.getElementById("adminPin").value.trim();

  // Try DB login first
  let loginOk = false;
  let adminData = null;
  try {
    const res = await apiPost("/admin/login", { pin });
    if (res.success) { loginOk = true; adminData = res.admin; ADMIN_ID = adminData.id; }
  } catch (e) {
    // Fallback to localStorage PIN
    if (pin === ADMIN_PIN) loginOk = true;
  }

  if (loginOk) {
    document.getElementById("loginBox").style.display      = "none";
    document.getElementById("adminDashboard").style.display = "block";
    showTab("refillBox");
    renderAdmin();
    loadSettings();
  } else {
    showPopup("Wrong PIN", "#dc3545");
    document.getElementById("adminPin").value = "";
  }
}

/* =================================================
   FORGOT PIN
   ================================================= */
function showForgotPanel() {
  document.getElementById("loginBox").style.display  = "none";
  document.getElementById("forgotBox").style.display = "block";
  ["masterKey","newPin","confirmPin"].forEach(id => document.getElementById(id).value = "");
}

function hideForgotPanel() {
  document.getElementById("forgotBox").style.display = "none";
  document.getElementById("loginBox").style.display  = "block";
}

async function resetPin() {
  const key     = document.getElementById("masterKey").value.trim();
  const newPin  = document.getElementById("newPin").value.trim();
  const confirm = document.getElementById("confirmPin").value.trim();

  if (newPin.length < 4 || !/^\d+$/.test(newPin)) return showPopup("PIN must be 4+ digits", "#dc3545");
  if (newPin !== confirm) return showPopup("PINs do not match", "#dc3545");

  // Try DB reset
  let ok = false;
  try {
    const res = await apiPost("/admin/reset-pin", { master_key: key, new_pin: newPin });
    if (res.success) ok = true;
    else { showPopup(res.error || "Wrong master key", "#dc3545"); return; }
  } catch (e) {
    // Fallback: local master key check
    if (key !== "ADMIN2024") { showPopup("Wrong master key", "#dc3545"); return; }
    ok = true;
  }

  if (ok) {
    ADMIN_PIN = newPin;
    localStorage.setItem("adminPin", ADMIN_PIN);
    showPopup("PIN Reset Successfully!", "#28a745");
    hideForgotPanel();
  }
}

/* =================================================
   ADMIN TABS
   ================================================= */
function showTab(id) {
  document.querySelectorAll(".tab-panel").forEach(p => p.style.display = "none");
  document.getElementById(id).style.display = "block";
  document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
  const tb = document.getElementById("tab-" + id);
  if (tb) tb.classList.add("active");

  if (id === "reportBox")   renderReport();
  if (id === "settingsBox") loadSettings();
  if (id === "refillBox")   renderAdmin();
}

/* =================================================
   ADMIN STOCK (Refill)
   ================================================= */
function renderAdmin() {
  const box = document.getElementById("adminProducts");
  box.innerHTML = "";
  products.forEach(p => {
    box.innerHTML += `
      <div class="card" style="flex-direction:column;align-items:center;text-align:center;padding:14px;gap:8px;">
        <img src="${p.img}" alt="${p.name}" style="width:60px;height:60px;object-fit:contain;">
        <h3 style="font-size:15px;">${p.name}</h3>
        <div style="font-size:13px;color:#555;">Stock: <b id="adminStock${p.id}">${p.stock}</b></div>
        <div class="qty" style="flex-direction:row;gap:8px;">
          <button onclick="adminMinus(${p.id})">&#8722;</button>
          <span>${p.stock}</span>
          <button onclick="adminPlus(${p.id})">+</button>
        </div>
      </div>`;
  });
}

async function adminPlus(id) {
  const p = products.find(x => x.id === id);
  try {
    const res = await apiPost("/admin/refill", { product_id: id, quantity: 1, admin_id: ADMIN_ID });
    if (res.success) p.stock = res.new_stock;
    else p.stock++;
  } catch (e) { p.stock++; }
  renderAdmin(); render();
}

async function adminMinus(id) {
  const p = products.find(x => x.id === id);
  if (p.stock > 0) {
    try {
      const res = await apiPost("/admin/refill", { product_id: id, quantity: -1, admin_id: ADMIN_ID });
      if (res.success) p.stock = res.new_stock;
      else p.stock--;
    } catch (e) { p.stock--; }
    renderAdmin(); render();
  }
}

/* =================================================
   REPORT — load from DB or localStorage
   ================================================= */
async function renderReport() {
  // Try DB first
  try {
    const data = await apiGet("/admin/report");
    if (data.success) {
      const s = data.summary;
      document.getElementById("rptTotalSales").innerText  = "\u20B9" + (parseFloat(s.total_revenue)||0).toFixed(2);
      document.getElementById("rptTransCount").innerText  = s.total_transactions;
      document.getElementById("rptItemsSold").innerText   = s.items_sold;
      document.getElementById("rptToday").innerText       = "\u20B9" + (parseFloat(s.today_revenue)||0).toFixed(2);

      const tbody = document.getElementById("reportTableBody");
      tbody.innerHTML = "";
      (data.product_stats || []).forEach(p => {
        tbody.innerHTML += `
          <tr>
            <td>${p.name}</td>
            <td>${p.qty_sold}</td>
            <td>&#8377;${parseFloat(p.revenue).toFixed(2)}</td>
            <td>${p.stock}</td>
          </tr>`;
      });

      const tl = document.getElementById("transactionList");
      if (!data.transactions.length) {
        tl.innerHTML = `<div style="padding:14px;text-align:center;color:#aaa;">No transactions yet</div>`;
      } else {
        tl.innerHTML = data.transactions.map(t => `
          <div class="trans-item">
            <div>
              <div style="font-weight:bold;font-size:13px;">${t.items}</div>
              <div class="trans-time">${t.created_at}</div>
            </div>
            <div class="trans-amount">&#8377;${parseFloat(t.total_amount).toFixed(2)}</div>
          </div>`).join("");
      }
      return;
    }
  } catch (e) {
    console.warn("Report API offline, using localStorage");
  }

  // Fallback to localStorage
  document.getElementById("rptTotalSales").innerText  = "\u20B9" + salesReport.totalRevenue;
  document.getElementById("rptTransCount").innerText  = salesReport.transactionCount;
  document.getElementById("rptItemsSold").innerText   = salesReport.itemsSold;
  document.getElementById("rptToday").innerText       = "\u20B9" + salesReport.todayRevenue;

  const tbody = document.getElementById("reportTableBody");
  tbody.innerHTML = "";
  products.forEach(p => {
    const stat = salesReport.productStats[p.id] || { qtySold:0, revenue:0 };
    tbody.innerHTML += `<tr><td>${p.name}</td><td>${stat.qtySold}</td><td>&#8377;${stat.revenue}</td><td>${p.stock}</td></tr>`;
  });

  const tl = document.getElementById("transactionList");
  if (!salesReport.transactions.length) {
    tl.innerHTML = `<div style="padding:14px;text-align:center;color:#aaa;">No transactions yet</div>`;
  } else {
    tl.innerHTML = salesReport.transactions.map(t => `
      <div class="trans-item">
        <div>
          <div style="font-weight:bold;font-size:13px;">${t.items}</div>
          <div class="trans-time">${t.time}</div>
        </div>
        <div class="trans-amount">&#8377;${t.total}</div>
      </div>`).join("");
  }
}

function clearReport() {
  if (!confirm("Clear all local sales data? (DB data stays intact)")) return;
  salesReport = {
    totalRevenue:0, transactionCount:0, itemsSold:0,
    todayRevenue:0, todayDate: new Date().toDateString(),
    productStats:{}, transactions:[]
  };
  saveLocalReport();
  renderReport();
  showPopup("Local Report Cleared", "#6c757d");
}

function printReport() { window.print(); }

async function exportCSV() {
  let rows = [["Product","Qty Sold","Revenue","Stock Left"]];
  try {
    const data = await apiGet("/admin/report");
    if (data.success) {
      (data.product_stats || []).forEach(p => {
        rows.push([p.name, p.qty_sold, parseFloat(p.revenue).toFixed(2), p.stock]);
      });
      rows.push([]);
      rows.push(["Total Revenue", parseFloat(data.summary.total_revenue).toFixed(2)]);
      rows.push(["Transactions", data.summary.total_transactions]);
    }
  } catch (e) {
    products.forEach(p => {
      const s = salesReport.productStats[p.id] || { qtySold:0, revenue:0 };
      rows.push([p.name, s.qtySold, s.revenue, p.stock]);
    });
    rows.push([]);
    rows.push(["Total Revenue", salesReport.totalRevenue]);
    rows.push(["Transactions",  salesReport.transactionCount]);
  }

  const csv  = rows.map(r => r.join(",")).join("\n");
  const blob = new Blob([csv], { type:"text/csv" });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement("a");
  a.href     = url;
  a.download = "sales_report_" + new Date().toLocaleDateString().replace(/\//g,"-") + ".csv";
  a.click();
  URL.revokeObjectURL(url);
  showPopup("CSV Downloaded", "#28a745");
}

/* =================================================
   SETTINGS
   ================================================= */
async function loadSettings() {
  document.getElementById("piIpInput").value   = SERVER_IP;
  document.getElementById("piPortInput").value = SERVER_PORT;
  document.getElementById("changePinInput").value   = "";
  document.getElementById("changePinConfirm").value = "";

  try {
    const data = await apiGet("/settings");
    if (data.success) {
      const s = data.settings;
      if (s.pi_ip)   document.getElementById("piIpInput").value   = s.pi_ip;
      if (s.pi_port) document.getElementById("piPortInput").value = s.pi_port;
    }
  } catch (e) { /* use localStorage values */ }
}

async function saveSettings() {
  const ip  = document.getElementById("piIpInput").value.trim();
  const port = document.getElementById("piPortInput").value.trim();
  const np  = document.getElementById("changePinInput").value.trim();
  const nc  = document.getElementById("changePinConfirm").value.trim();

  if (np || nc) {
    if (np.length < 4 || !/^\d+$/.test(np)) return showPopup("PIN must be 4+ digits", "#dc3545");
    if (np !== nc) return showPopup("PINs do not match", "#dc3545");
    ADMIN_PIN = np;
    localStorage.setItem("adminPin", ADMIN_PIN);
  }

  if (ip)   { SERVER_IP   = ip;   localStorage.setItem("piIp",   ip); }
  if (port) { SERVER_PORT = port; localStorage.setItem("piPort", port); }

  try {
    await apiPost("/settings", {
      pi_ip: ip, pi_port: port,
      ...(np ? { admin_pin: np } : {})
    });
  } catch (e) { /* saved locally */ }

  showPopup("Settings Saved!", "#28a745");
}

async function testConnection() {
  const ip   = document.getElementById("piIpInput").value.trim() || SERVER_IP;
  const port = document.getElementById("piPortInput").value.trim() || SERVER_PORT;
  const cs   = document.getElementById("connStatus");
  cs.style.background = "#fff3cd";
  cs.style.color = "#856404";
  cs.innerText = `Testing ${ip}:${port} ...`;

  try {
    const res = await fetch(`http://${ip}:${port}/status`, { signal: AbortSignal.timeout(4000) });
    const data = await res.json();
    cs.style.background = "#d4edda"; cs.style.color = "#155724";
    cs.innerText = `Connected! ${data.db === "connected" ? "MySQL DB online ✓" : "Pi online (DB offline)"}`;
  } catch (e) {
    cs.style.background = "#f8d7da"; cs.style.color = "#721c24";
    cs.innerText = "Cannot reach Pi. Check IP/Port or network.";
  }
}

/* =================================================
   LOGO LONG PRESS
   ================================================= */
let pressTimer;
document.addEventListener("DOMContentLoaded", function () {
  const logo = document.getElementById("logoBtn");
  if (!logo) return;

  logo.addEventListener("click", openAdmin);
  logo.addEventListener("mousedown",  () => { pressTimer = setTimeout(openAdmin, 1200); });
  logo.addEventListener("mouseup",    () => clearTimeout(pressTimer));
  logo.addEventListener("mouseleave", () => clearTimeout(pressTimer));
  logo.addEventListener("touchstart", () => { pressTimer = setTimeout(openAdmin, 1200); }, { passive:true });
  logo.addEventListener("touchend",   () => clearTimeout(pressTimer));
  logo.addEventListener("touchmove",  () => clearTimeout(pressTimer));

  document.getElementById("adminPin").addEventListener("keydown", e => {
    if (e.key === "Enter") loginAdmin();
  });
});

/* =================================================
   POPUP
   ================================================= */
function showPopup(message, color) {
  const popup = document.createElement("div");
  popup.innerText = message;
  popup.style.cssText = `
    position:fixed; top:20px; left:50%; transform:translateX(-50%);
    background:${color}; color:#fff;
    padding:12px 22px; font-size:15px; border-radius:12px;
    z-index:9999; box-shadow:0 4px 20px rgba(0,0,0,.3);
    font-weight:bold; text-align:center; white-space:nowrap;
  `;
  document.body.appendChild(popup);
  setTimeout(() => popup.remove(), 2800);
}

/* =================================================
   INIT
   ================================================= */
loadProducts();  // Load from DB (fallback to localStorage)
