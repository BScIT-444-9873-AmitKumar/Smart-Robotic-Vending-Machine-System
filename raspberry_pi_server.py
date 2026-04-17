#!/usr/bin/env python3
"""
================================================================
  Robot Vending Machine — Flask + MySQL Backend Server
  ----------------------------------------------------------------
  Runs on Raspberry Pi (or any PC for testing).
  Serves REST API for the vending UI (index.html).

  Install:
      pip3 install flask flask-cors mysql-connector-python

  Setup MySQL first:
      mysql -u root -p < database/schema.sql

  Run:
      python3 raspberry_pi_server.py
================================================================
"""

from flask import Flask, request, jsonify
from flask_cors import CORS
import mysql.connector
from mysql.connector import Error
import hashlib
import time
import socket
import os

app = Flask(__name__)
CORS(app)

# ================================================================
#  DATABASE CONFIG  — edit to match your MySQL setup
# ================================================================
DB_CONFIG = {
    "host":     os.getenv("DB_HOST",     "localhost"),
    "port":     int(os.getenv("DB_PORT", 3306)),
    "user":     os.getenv("DB_USER",     "root"),
    "password": os.getenv("DB_PASSWORD", ""),          # ← set your MySQL password
    "database": os.getenv("DB_NAME",     "vending_machine"),
    "charset":  "utf8mb4",
    "autocommit": False
}

# ================================================================
#  L298N DC MOTOR — GPIO PIN MAPPING  (BCM numbering)
#
#  L298N Driver 1  (controls Motor 1 and Motor 2)
#    IN1 → GPIO 17  |  IN2 → GPIO 27   →  OUT1/OUT2 → Motor 1
#    IN3 → GPIO 22  |  IN4 → GPIO 23   →  OUT3/OUT4 → Motor 2
#
#  L298N Driver 2  (controls Motor 3 and Motor 4)
#    IN1 → GPIO  5  |  IN2 → GPIO  6   →  OUT1/OUT2 → Motor 3
#    IN3 → GPIO 13  |  IN4 → GPIO 19   →  OUT3/OUT4 → Motor 4
#
#  L298N Driver 3  (controls Motor 5 only)
#    IN1 → GPIO 26  |  IN2 → GPIO 16   →  OUT1/OUT2 → Motor 5
#    OUT3/OUT4 → not used
#
#  Each motor is defined by its two IN pins: (IN_A, IN_B)
#  To spin FORWARD : IN_A = HIGH, IN_B = LOW
#  To stop         : IN_A = LOW,  IN_B = LOW
# ================================================================

# product_id → (IN_A_pin, IN_B_pin)
MOTOR_PINS = {
    1: (17, 27),   # Driver 1 — OUT1/OUT2 — Motor 1
    2: (22, 23),   # Driver 1 — OUT3/OUT4 — Motor 2
    3: ( 5,  6),   # Driver 2 — OUT1/OUT2 — Motor 3
    4: (13, 19),   # Driver 2 — OUT3/OUT4 — Motor 4
    5: (26, 16),   # Driver 3 — OUT1/OUT2 — Motor 5
}

# How long (seconds) the motor runs per item dispensed
MOTOR_RUN_SECONDS = 2

# ── GPIO INITIALISATION ──────────────────────────────────────────
# Runs once at startup. Safe on real Pi; skipped automatically
# on a PC/laptop where RPi.GPIO is not installed.
GPIO_READY = False
try:
    import RPi.GPIO as GPIO

    GPIO.setwarnings(False)          # suppress "channel already in use" noise
    GPIO.setmode(GPIO.BCM)           # use BCM (Broadcom) pin numbering

    # Set every IN pin as OUTPUT and make sure motors start stopped
    all_pins = [pin for pair in MOTOR_PINS.values() for pin in pair]
    for pin in all_pins:
        GPIO.setup(pin, GPIO.OUT)
        GPIO.output(pin, GPIO.LOW)   # LOW = motor stopped

    GPIO_READY = True
    print("[GPIO] L298N motor pins initialised OK")

except ImportError:
    # Running on a PC for development — no hardware present
    print("[GPIO] RPi.GPIO not found — running in SIMULATION mode (no real motors)")
except Exception as gpio_err:
    # Some other GPIO problem (permissions, wrong board, etc.)
    print(f"[GPIO] Init error: {gpio_err} — running in SIMULATION mode")


# ================================================================
#  DB HELPERS
# ================================================================
def get_db():
    """Open a new MySQL connection."""
    return mysql.connector.connect(**DB_CONFIG)


def sha256(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def dispense_motor(product_id: int, quantity: int):
    """
    Run the DC motor for the given product slot.

    Uses L298N H-bridge driver.
    Each item = MOTOR_RUN_SECONDS seconds of motor spin, then stop.
    quantity > 1 means the motor runs that many times in a row.

    If GPIO is not available (e.g. running on a PC), this function
    just prints a log line so the rest of the system keeps working.
    """

    # Look up which GPIO pins control this product's motor
    pins = MOTOR_PINS.get(product_id)

    if pins is None:
        # product_id has no motor mapped — log and return safely
        print(f"[MOTOR] WARNING: No motor mapped for product_id={product_id}")
        return

    in_a, in_b = pins   # unpack the two L298N input pins

    if not GPIO_READY:
        # Simulation mode — just print what would happen
        print(f"[MOTOR SIM] Product {product_id} → GPIO IN_A={in_a}, IN_B={in_b} "
              f"| {quantity} item(s) × {MOTOR_RUN_SECONDS}s")
        return

    # ── REAL MOTOR CONTROL ───────────────────────────────────────
    print(f"[MOTOR] Product {product_id} → GPIO {in_a}/{in_b} "
          f"| Running {quantity} item(s) × {MOTOR_RUN_SECONDS}s each")

    try:
        for item_num in range(quantity):
            # ── SPIN FORWARD ──
            # IN_A = HIGH, IN_B = LOW  →  motor turns forward
            GPIO.output(in_a, GPIO.HIGH)
            GPIO.output(in_b, GPIO.LOW)
            print(f"[MOTOR] Product {product_id} — item {item_num + 1}/{quantity} spinning...")

            time.sleep(MOTOR_RUN_SECONDS)   # motor runs for 2 seconds

            # ── STOP ──
            # Both LOW = motor coasts to a stop
            GPIO.output(in_a, GPIO.LOW)
            GPIO.output(in_b, GPIO.LOW)
            print(f"[MOTOR] Product {product_id} — item {item_num + 1}/{quantity} stopped")

            # Small gap between multiple dispenses for the same product
            if item_num < quantity - 1:
                time.sleep(0.3)

    except Exception as motor_err:
        # If anything goes wrong with GPIO, stop the motor and log
        # Do NOT crash the Flask server — just report the error
        try:
            GPIO.output(in_a, GPIO.LOW)
            GPIO.output(in_b, GPIO.LOW)
        except Exception:
            pass
        print(f"[MOTOR] ERROR on product {product_id}: {motor_err}")


# ================================================================
#  ROUTE 1 — Health check
# ================================================================
@app.route("/status", methods=["GET"])
def status():
    try:
        db = get_db(); db.close()
        return jsonify({"status": "ok", "db": "connected"}), 200
    except Error as e:
        return jsonify({"status": "ok", "db": "disconnected", "error": str(e)}), 200


# ================================================================
#  ROUTE 2 — Get all products with live stock
# ================================================================
@app.route("/products", methods=["GET"])
def get_products():
    try:
        db  = get_db()
        cur = db.cursor(dictionary=True)
        cur.execute("""
            SELECT p.id, p.name, p.price, p.image_path AS img,
                   i.current_stock AS stock, i.slot_number,
                   c.name AS category
            FROM   products p
            JOIN   inventory i ON i.product_id = p.id
            JOIN   categories c ON c.id = p.category_id
            WHERE  p.is_active = 1
            ORDER  BY i.slot_number
        """)
        rows = cur.fetchall()
        cur.close(); db.close()
        return jsonify({"success": True, "products": rows}), 200
    except Error as e:
        return jsonify({"success": False, "error": str(e)}), 500


# ================================================================
#  ROUTE 3 — Checkout: save transaction + deduct stock + dispense
# ================================================================
@app.route("/dispense", methods=["POST"])
def dispense():
    data = request.get_json()
    cart = data.get("cart", {})       # { "1": 2, "3": 1 }
    customer_id = data.get("customer_id", None)
    payment_method = data.get("payment_method", "qr")

    if not cart:
        return jsonify({"error": "Empty cart"}), 400

    try:
        db  = get_db()
        cur = db.cursor(dictionary=True)

        # -- Calculate total
        total = 0.0
        items = []
        for pid_str, qty in cart.items():
            pid = int(pid_str)
            cur.execute("SELECT price, name FROM products WHERE id=%s", (pid,))
            prod = cur.fetchone()
            if not prod:
                db.close()
                return jsonify({"error": f"Product {pid} not found"}), 404
            total += float(prod["price"]) * qty
            items.append({"id": pid, "qty": qty, "price": float(prod["price"]), "name": prod["name"]})

        # -- Insert transaction
        cur.execute("""
            INSERT INTO transactions (customer_id, total_amount, payment_method, payment_status, dispensed)
            VALUES (%s, %s, %s, 'paid', 0)
        """, (customer_id, total, payment_method))
        trans_id = cur.lastrowid

        # -- Insert transaction_items + deduct inventory
        for item in items:
            cur.execute("""
                INSERT INTO transaction_items (transaction_id, product_id, quantity, unit_price)
                VALUES (%s, %s, %s, %s)
            """, (trans_id, item["id"], item["qty"], item["price"]))

            cur.execute("""
                UPDATE inventory
                SET    current_stock = GREATEST(current_stock - %s, 0)
                WHERE  product_id = %s
            """, (item["qty"], item["id"]))

        # -- Update customer loyalty points (if logged in)
        if customer_id:
            points = int(total)
            cur.execute("""
                UPDATE customers
                SET loyalty_points = loyalty_points + %s,
                    total_spent    = total_spent + %s,
                    last_visit     = NOW()
                WHERE id = %s
            """, (points, total, customer_id))

        # -- Mark dispensed
        cur.execute("UPDATE transactions SET dispensed=1 WHERE id=%s", (trans_id,))
        db.commit()

        # -- Trigger motors
        for pid_str, qty in cart.items():
            dispense_motor(int(pid_str), qty)

        cur.close(); db.close()
        return jsonify({"success": True, "transaction_id": trans_id, "total": total}), 200

    except Error as e:
        if db.is_connected():
            db.rollback(); db.close()
        return jsonify({"success": False, "error": str(e)}), 500


# ================================================================
#  ROUTE 4 — Admin login
# ================================================================
@app.route("/admin/login", methods=["POST"])
def admin_login():
    data = request.get_json()
    pin  = data.get("pin", "")
    try:
        db  = get_db()
        cur = db.cursor(dictionary=True)
        cur.execute("""
            SELECT id, username, role
            FROM   admins
            WHERE  pin_hash = SHA2(%s, 256) AND is_active = 1
        """, (pin,))
        admin = cur.fetchone()
        if admin:
            cur.execute("UPDATE admins SET last_login=NOW() WHERE id=%s", (admin["id"],))
            cur.execute("""
                INSERT INTO admin_logs (admin_id, action, details)
                VALUES (%s, 'LOGIN', 'Admin login successful')
            """, (admin["id"],))
            db.commit()
            cur.close(); db.close()
            return jsonify({"success": True, "admin": admin}), 200
        else:
            cur.close(); db.close()
            return jsonify({"success": False, "error": "Wrong PIN"}), 401
    except Error as e:
        return jsonify({"success": False, "error": str(e)}), 500


# ================================================================
#  ROUTE 5 — Forgot / Reset PIN
# ================================================================
@app.route("/admin/reset-pin", methods=["POST"])
def reset_pin():
    data       = request.get_json()
    master_key = data.get("master_key", "")
    new_pin    = data.get("new_pin", "")
    try:
        db  = get_db()
        cur = db.cursor(dictionary=True)
        # Verify master key
        cur.execute("""
            SELECT id FROM admins
            WHERE master_key = SHA2(%s, 256) AND is_active = 1
        """, (master_key,))
        admin = cur.fetchone()
        if not admin:
            cur.close(); db.close()
            return jsonify({"success": False, "error": "Invalid master key"}), 401

        # Update PIN
        cur.execute("""
            UPDATE admins SET pin_hash = SHA2(%s, 256) WHERE id=%s
        """, (new_pin, admin["id"]))
        # Also update plain setting for UI fallback
        cur.execute("""
            UPDATE machine_settings SET value=%s WHERE setting_key='admin_pin'
        """, (new_pin,))
        cur.execute("""
            INSERT INTO admin_logs (admin_id, action, details)
            VALUES (%s, 'RESET_PIN', 'PIN reset via master key')
        """, (admin["id"],))
        db.commit()
        cur.close(); db.close()
        return jsonify({"success": True, "message": "PIN updated"}), 200
    except Error as e:
        return jsonify({"success": False, "error": str(e)}), 500


# ================================================================
#  ROUTE 6 — Refill stock
# ================================================================
@app.route("/admin/refill", methods=["POST"])
def refill():
    data       = request.get_json()
    product_id = int(data.get("product_id", 0))
    quantity   = int(data.get("quantity", 0))
    admin_id   = int(data.get("admin_id", 1))
    try:
        db  = get_db()
        cur = db.cursor(dictionary=True)
        cur.execute("SELECT current_stock FROM inventory WHERE product_id=%s", (product_id,))
        row = cur.fetchone()
        if not row:
            cur.close(); db.close()
            return jsonify({"success": False, "error": "Product not found"}), 404

        before = row["current_stock"]
        after  = before + quantity
        cur.execute("""
            UPDATE inventory
            SET current_stock=LEAST(%s, max_capacity), last_refilled=NOW()
            WHERE product_id=%s
        """, (after, product_id))
        cur.execute("""
            INSERT INTO refill_logs (product_id, admin_id, quantity_added, stock_before, stock_after)
            VALUES (%s, %s, %s, %s, %s)
        """, (product_id, admin_id, quantity, before, min(after, 10)))
        cur.execute("""
            INSERT INTO admin_logs (admin_id, action, details)
            VALUES (%s, 'REFILL', %s)
        """, (admin_id, f"Product {product_id}: +{quantity} units"))
        db.commit()
        cur.close(); db.close()
        return jsonify({"success": True, "new_stock": min(after, 10)}), 200
    except Error as e:
        return jsonify({"success": False, "error": str(e)}), 500


# ================================================================
#  ROUTE 7 — Sales report
# ================================================================
@app.route("/admin/report", methods=["GET"])
def report():
    try:
        db  = get_db()
        cur = db.cursor(dictionary=True)

        # Summary
        cur.execute("""
            SELECT
                IFNULL(SUM(total_amount), 0)  AS total_revenue,
                COUNT(*)                       AS total_transactions,
                IFNULL(SUM(ti.total_qty), 0)  AS items_sold,
                IFNULL(SUM(CASE WHEN DATE(t.created_at)=CURDATE()
                           THEN total_amount ELSE 0 END), 0) AS today_revenue
            FROM transactions t
            LEFT JOIN (
                SELECT transaction_id, SUM(quantity) AS total_qty
                FROM transaction_items GROUP BY transaction_id
            ) ti ON ti.transaction_id = t.id
            WHERE t.payment_status = 'paid'
        """)
        summary = cur.fetchone()

        # Product-wise
        cur.execute("""
            SELECT p.name, p.image_path AS img,
                   IFNULL(SUM(ti.quantity), 0)    AS qty_sold,
                   IFNULL(SUM(ti.subtotal), 0)    AS revenue,
                   i.current_stock AS stock
            FROM   products p
            LEFT   JOIN transaction_items ti ON ti.product_id = p.id
            LEFT   JOIN transactions t  ON t.id = ti.transaction_id AND t.payment_status='paid'
            JOIN   inventory i ON i.product_id = p.id
            WHERE  p.is_active = 1
            GROUP  BY p.id
            ORDER  BY revenue DESC
        """)
        product_stats = cur.fetchall()

        # Recent transactions (last 50)
        cur.execute("""
            SELECT t.id, t.total_amount, t.payment_method,
                   t.created_at, t.dispensed,
                   GROUP_CONCAT(CONCAT(p.name,' x',ti.quantity) SEPARATOR ', ') AS items
            FROM   transactions t
            JOIN   transaction_items ti ON ti.transaction_id = t.id
            JOIN   products p ON p.id = ti.product_id
            WHERE  t.payment_status = 'paid'
            GROUP  BY t.id
            ORDER  BY t.created_at DESC
            LIMIT  50
        """)
        transactions = cur.fetchall()
        # Convert datetime to string
        for tx in transactions:
            tx["created_at"] = str(tx["created_at"])

        cur.close(); db.close()
        return jsonify({
            "success": True,
            "summary": summary,
            "product_stats": product_stats,
            "transactions": transactions
        }), 200
    except Error as e:
        return jsonify({"success": False, "error": str(e)}), 500


# ================================================================
#  ROUTE 8 — Get / Save machine settings
# ================================================================
@app.route("/settings", methods=["GET"])
def get_settings():
    try:
        db  = get_db()
        cur = db.cursor(dictionary=True)
        cur.execute("SELECT setting_key, value FROM machine_settings")
        rows = {r["setting_key"]: r["value"] for r in cur.fetchall()}
        cur.close(); db.close()
        return jsonify({"success": True, "settings": rows}), 200
    except Error as e:
        return jsonify({"success": False, "error": str(e)}), 500


@app.route("/settings", methods=["POST"])
def save_settings():
    data = request.get_json()
    try:
        db  = get_db()
        cur = db.cursor()
        for key, val in data.items():
            cur.execute("""
                INSERT INTO machine_settings (setting_key, value)
                VALUES (%s, %s)
                ON DUPLICATE KEY UPDATE value=%s
            """, (key, str(val), str(val)))
        db.commit()
        cur.close(); db.close()
        return jsonify({"success": True}), 200
    except Error as e:
        return jsonify({"success": False, "error": str(e)}), 500


# ================================================================
#  ROUTE 9 — Customers (register / lookup)
# ================================================================
@app.route("/customer", methods=["POST"])
def upsert_customer():
    data  = request.get_json()
    phone = data.get("phone", "").strip()
    name  = data.get("name",  "Guest")
    if not phone:
        return jsonify({"success": False, "error": "Phone required"}), 400
    try:
        db  = get_db()
        cur = db.cursor(dictionary=True)
        cur.execute("SELECT * FROM customers WHERE phone=%s", (phone,))
        cust = cur.fetchone()
        if cust:
            cur.execute("UPDATE customers SET last_visit=NOW() WHERE id=%s", (cust["id"],))
            db.commit()
            cur.close(); db.close()
            return jsonify({"success": True, "customer": cust, "new": False}), 200
        else:
            cur.execute("""
                INSERT INTO customers (name, phone) VALUES (%s, %s)
            """, (name, phone))
            db.commit()
            cid = cur.lastrowid
            cur.execute("SELECT * FROM customers WHERE id=%s", (cid,))
            cust = cur.fetchone()
            cur.close(); db.close()
            return jsonify({"success": True, "customer": cust, "new": True}), 201
    except Error as e:
        return jsonify({"success": False, "error": str(e)}), 500


# ================================================================
#  ROUTE 10 — Refill logs (admin view)
# ================================================================
@app.route("/admin/refill-logs", methods=["GET"])
def refill_logs():
    try:
        db  = get_db()
        cur = db.cursor(dictionary=True)
        cur.execute("""
            SELECT rl.id, p.name AS product, rl.quantity_added,
                   rl.stock_before, rl.stock_after,
                   a.username AS admin, rl.created_at
            FROM   refill_logs rl
            JOIN   products p ON p.id = rl.product_id
            JOIN   admins   a ON a.id = rl.admin_id
            ORDER  BY rl.created_at DESC
            LIMIT  100
        """)
        logs = cur.fetchall()
        for l in logs:
            l["created_at"] = str(l["created_at"])
        cur.close(); db.close()
        return jsonify({"success": True, "logs": logs}), 200
    except Error as e:
        return jsonify({"success": False, "error": str(e)}), 500


# ================================================================
#  STARTUP
# ================================================================
if __name__ == "__main__":
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        local_ip = s.getsockname()[0]
        s.close()
    except:
        local_ip = "127.0.0.1"

    print("=" * 58)
    print("  Robot Vending Machine — Flask + MySQL + L298N Motors")
    print(f"  Running at : http://{local_ip}:5000")
    print(f"  GPIO mode  : {'ACTIVE — real L298N motors' if GPIO_READY else 'SIMULATION — no hardware'}")
    print(f"  Motor slots: {len(MOTOR_PINS)} mapped  |  {MOTOR_RUN_SECONDS}s per item")
    print("=" * 58)
    app.run(host="0.0.0.0", port=5000, debug=False)
