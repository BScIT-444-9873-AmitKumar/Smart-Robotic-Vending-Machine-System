# Robot Vending Machine — Full Setup Guide (MySQL + Flask + UI)

---

## PROJECT STRUCTURE

```
robot_vending_ui_enhanced/
├── index.html                  ← Vending machine UI (open in browser)
├── script.js                   ← Frontend logic + API calls
├── style.css                   ← Responsive styles
├── raspberry_pi_server.py      ← Flask + MySQL backend server
├── database/
│   └── schema.sql              ← MySQL 10-table database schema
└── images/                     ← Product & ad images
```

---

## DATABASE TABLES (10 Tables)

| # | Table              | Purpose                                  |
|---|--------------------|-----------------------------------------  |
| 1 | categories         | Product categories (Snacks, Drinks, etc.) |
| 2 | products           | Product catalog (name, price, image)      |
| 3 | inventory          | Live stock per slot in the machine        |
| 4 | customers          | Loyalty customer profiles                 |
| 5 | transactions       | Each completed purchase                   |
| 6 | transaction_items  | Line items per transaction                |
| 7 | admins             | Admin users with hashed PINs              |
| 8 | admin_logs         | Full audit trail of admin actions         |
| 9 | refill_logs        | Every stock refill recorded               |
|10 | machine_settings   | Pi IP, port, PIN, and other config        |

---

## PART 1 — Install MySQL

### Windows
1. Download MySQL Community Server: https://dev.mysql.com/downloads/mysql/
2. Run installer → choose "Developer Default"
3. Set a root password when prompted (remember it!)

### Raspberry Pi / Linux
```bash
sudo apt update
sudo apt install mysql-server -y
sudo mysql_secure_installation
```

### Mac
```bash
brew install mysql
brew services start mysql
```

---

## PART 2 — Setup the Database

1. Open MySQL command line:
   - Windows: search "MySQL Command Line Client"
   - Linux/Mac: `mysql -u root -p`

2. Run the schema file:
```sql
SOURCE /path/to/robot_vending_ui_enhanced/database/schema.sql;
```

Or paste all contents of `database/schema.sql` into the MySQL prompt.

3. Verify tables created:
```sql
USE vending_machine;
SHOW TABLES;
```
You should see all 10 tables listed.

---

## PART 3 — Setup the Flask Server

### Install Python packages
```bash
pip3 install flask flask-cors mysql-connector-python
```

### Configure database password
Open `raspberry_pi_server.py` and find this section:
```python
DB_CONFIG = {
    "host":     "localhost",
    "user":     "root",
    "password": "",     ← CHANGE THIS to your MySQL root password
    "database": "vending_machine",
}
```

### Start the server
```bash
python3 raspberry_pi_server.py
```
Output example:
```
=============================================
  Robot Vending Machine — Flask + MySQL Server
  Running at: http://192.168.1.100:5000
=============================================
```

---

## PART 4 — Run the UI

### Option A — VS Code Live Server (Recommended)
1. Install VS Code: https://code.visualstudio.com
2. Install extension: Live Server (by Ritwick Dey)
3. Open the project folder in VS Code
4. Right-click `index.html` → "Open with Live Server"
5. Browser opens at `http://127.0.0.1:5500`

### Option B — Python simple server
```bash
cd robot_vending_ui_enhanced
python3 -m http.server 5500
```
Then open: `http://localhost:5500`

---

## PART 5 — Connect UI to the Pi/Server

1. Open vending machine UI in browser
2. Long-press or click the Robot Logo → Admin Login
3. Enter PIN: **1234** (default)
4. Go to **Settings** tab
5. Set:
   - Pi IP Address: `192.168.1.100` (your machine running Flask)
   - Port: `5000`
6. Click **Test Pi** → should show "MySQL DB online ✓"
7. Click **Save Settings**

---

## PART 6 — Access from Phone (same WiFi)

1. Find your laptop IP:
   - Windows: `ipconfig` → IPv4 Address
   - Mac/Linux: `ifconfig` → inet address
2. Make sure phone and laptop are on **same WiFi**
3. Open phone browser → `http://<laptop-ip>:5500`

---

## API ENDPOINTS

| Method | Endpoint             | Description                   |
|--------|---------------------|-------------------------------|
| GET    | /status              | Health check + DB status      |
| GET    | /products            | Load products from DB         |
| POST   | /dispense            | Process purchase + save to DB |
| POST   | /admin/login         | Admin login (checks DB)       |
| POST   | /admin/reset-pin     | Forgot PIN via master key     |
| POST   | /admin/refill        | Refill stock + log to DB      |
| GET    | /admin/report        | Full sales report from DB     |
| GET    | /settings            | Load machine settings from DB |
| POST   | /settings            | Save settings to DB           |
| POST   | /customer            | Register/lookup customer      |
| GET    | /admin/refill-logs   | View refill history           |

---

## DEFAULT CREDENTIALS

| Credential     | Default Value |
|----------------|---------------|
| Admin PIN      | 1234          |
| Master Key     | ADMIN2024     |
| MySQL User     | root          |
| MySQL DB Name  | vending_machine |
| Flask Port     | 5000          |

**Change the master key in `schema.sql` before deploying!**

---

## TROUBLESHOOTING

**"Cannot reach Pi" error:**
- Is `raspberry_pi_server.py` running? (`python3 raspberry_pi_server.py`)
- Check IP address in Settings matches your machine
- Allow port 5000 through firewall: `sudo ufw allow 5000`

**Database connection error:**
- Check MySQL is running: `sudo systemctl status mysql`
- Verify password in `DB_CONFIG` inside `raspberry_pi_server.py`
- Test manually: `mysql -u root -p vending_machine`

**UI shows old data after buying:**
- UI auto-refreshes from DB after each purchase
- If DB is offline, it shows localStorage data (offline mode)

**Port 5500 already in use:**
- Change port: `python3 -m http.server 8080`
- Or use VS Code Live Server (it auto-picks a free port)
