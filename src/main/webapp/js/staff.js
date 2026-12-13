"use strict";

let user = null;
let csrfToken = null;
let allOrders = [];
let ordersSnapshot = "";
let staffMenu = [];
let menuSnapshot = "";
let activeView = "queue";
let queueFilter = "ALL_ACTIVE";
let historyFilter = "ALL";
let posCategory = "";
let posDietFilter = "ALL";
let initialCounterStatus = "PLACED";
const counterTicket = new Map();
let updating = false;
let ordersRequest = null;
let requestVersion = 0;
let confirmCancelId = null;
let studentLookupTimer = null;

// Order editor state
let editingOrder = null;
const editItems = new Map();

// Pickup PIN & QR verification state
const pinDrafts = new Map();
const pinErrors = new Map();
const verifyingOrders = new Set();
let qrScanner = null;
let qrScanning = false;
let qrProcessing = false;

function request(path, options) {
    const owner = user;
    return apiRequest(path, options, {
        getCsrf: () => csrfToken,
        onUnauthorized: owner ? () => {
            window.location.replace("index.html?role=staff");
        } : null
    });
}

function isActiveStatus(status) {
    return status === "PLACED" || status === "PREPARING" || status === "READY";
}

function matchesSearch(order, term) {
    if (!term) return true;
    const needle = term.toLocaleLowerCase("en-IN");
    if (order.token.toLocaleLowerCase("en-IN").includes(needle)) return true;
    if ((order.studentName || "").toLocaleLowerCase("en-IN").includes(needle)) return true;
    if (order.counterOrder && "counter walk-in".includes(needle)) return true;
    return order.items.some((item) => item.name.toLocaleLowerCase("en-IN").includes(needle));
}

function switchView(viewName) {
    activeView = viewName;
    const views = {
        queue: "staff-queue-view",
        "take-order": "staff-take-order-view",
        history: "staff-history-view",
        "menu-manage": "staff-menu-view"
    };
    for (const [key, sectionId] of Object.entries(views)) {
        byId(sectionId).hidden = key !== viewName;
    }
    for (const btn of document.querySelectorAll("[data-staff-view]")) {
        if (btn.dataset.staffView === viewName) btn.setAttribute("aria-current", "page");
        else btn.removeAttribute("aria-current");
    }
    if (viewName === "take-order" && !staffMenu.length) loadStaffMenu();
    if (viewName === "menu-manage" && !staffMenu.length) loadStaffMenu();
}

function renderMetrics() {
    const active = allOrders.filter((o) => isActiveStatus(o.status));
    byId("staff-active-count").textContent = active.length;
    byId("staff-placed-count").textContent = active.filter((o) => o.status === "PLACED").length;
    byId("staff-preparing-count").textContent = active.filter((o) => o.status === "PREPARING").length;
    byId("staff-ready-count").textContent = active.filter((o) => o.status === "READY").length;
    byId("staff-delivered-count").textContent = allOrders.filter((o) => o.status === "DELIVERED").length;

    const badge = byId("nav-queue-badge");
    badge.textContent = active.length;
    badge.hidden = active.length === 0;
}

function buildOrderCard(order) {
    const state = statuses[order.status] || { label: order.status };
    const card = element("article", "panel order-card" + (state.next ? " active-order" : ""));
    const header = element("div", "order-card-heading");
    const summary = element("div", "order-card-title");
    summary.append(element("h3", "token", order.token));

    const customerLine = order.counterOrder
        ? (order.studentName ? `Walk-in · ${order.studentName}` : "Walk-in customer")
        : (order.studentName || "Student");
    summary.append(element("p", "order-student", customerLine));

    const date = new Date(order.createdAt);
    if (!Number.isNaN(date.getTime())) {
        const time = element("time", "order-date", dateTime.format(date));
        time.dateTime = date.toISOString();
        summary.append(time);
    }

    const badges = element("div", "order-badges");
    badges.append(
        element("span", "order-source-badge " + (order.counterOrder ? "counter" : "online"),
            order.counterOrder ? "Counter" : "Online"),
        element("span", "status " + order.status.toLowerCase(), state.label)
    );
    header.append(summary, badges);
    card.append(header);

    const lines = element("ul", "order-items");
    for (const item of order.items) {
        const line = element("li", "order-item");
        const description = element("div", "order-item-description");
        description.append(
            element("strong", "", item.name),
            element("span", "", item.quantity + " × " + money.format(item.unitPrice))
        );
        line.append(
            foodPhoto(item.name),
            description,
            element("span", "order-line-price", money.format(item.quantity * item.unitPrice))
        );
        lines.append(line);
    }
    card.append(lines);

    const footer = element("div", "order-card-footer");
    const total = element("p", "order-card-total");
    total.append(element("span", "", "Total"), element("strong", "", money.format(order.total)));
    footer.append(total);

    if (order.status !== "READY") {
        pinDrafts.delete(order.id);
        pinErrors.delete(order.id);
    }

    if (isActiveStatus(order.status)) {
        const actions = element("div", "staff-card-actions");
        if (order.status === "PLACED" || order.status === "PREPARING") {
            const editBtn = button("Edit items", "outline", () => openEditDialog(order));
            editBtn.disabled = updating;
            actions.append(editBtn);
        }
        if (confirmCancelId === order.id) {
            const keepBtn = button("Keep", "outline", () => {
                confirmCancelId = null;
                renderOrdersViews();
            });
            const confirmBtn = button("Confirm cancel", "danger-confirm", () => {
                confirmCancelId = null;
                changeOrderStatus(order, "CANCELLED");
            });
            keepBtn.disabled = updating;
            confirmBtn.disabled = updating;
            actions.append(keepBtn, confirmBtn);
        } else {
            const cancelBtn = button("Cancel", "danger-outline", () => {
                confirmCancelId = order.id;
                renderOrdersViews();
            });
            cancelBtn.disabled = updating || verifyingOrders.has(order.id);
            actions.append(cancelBtn);
        }
        if (state.next && order.status !== "READY") {
            const advanceBtn = button(state.action, "primary", () => changeOrderStatus(order, state.next));
            advanceBtn.dataset.orderAction = order.id;
            advanceBtn.setAttribute("aria-label", state.action + " " + order.token);
            advanceBtn.disabled = updating;
            actions.append(advanceBtn);
        }
        footer.append(actions);

        if (order.status === "READY") {
            const handoff = element("form", "staff-pin-handoff");
            handoff.noValidate = true;

            const row = element("div", "staff-pin-row");
            const inputId = `pin-input-${order.id}-${Math.random().toString(36).slice(2, 6)}`;
            const label = element("label", "menu-visually-hidden", `4-digit pickup PIN for ${order.token}`);
            label.setAttribute("for", inputId);

            const pinInput = document.createElement("input");
            pinInput.id = inputId;
            pinInput.className = "staff-pin-input";
            pinInput.type = "text";
            pinInput.maxLength = 4;
            pinInput.inputMode = "numeric";
            pinInput.pattern = "[0-9]{4}";
            pinInput.autocomplete = "one-time-code";
            pinInput.placeholder = "4-digit PIN";
            pinInput.setAttribute("aria-label", `4-digit pickup PIN for ${order.token}`);
            pinInput.dataset.pinInput = String(order.id);
            pinInput.value = pinDrafts.get(order.id) || "";
            const isVerifying = verifyingOrders.has(order.id);
            pinInput.disabled = updating || isVerifying;

            const verifyBtn = document.createElement("button");
            verifyBtn.type = "submit";
            verifyBtn.className = "button primary staff-verify-btn";
            verifyBtn.textContent = isVerifying ? "Verifying…" : "Verify & Hand Off";
            verifyBtn.disabled = updating || isVerifying;

            const errorBox = element("p", "staff-pin-error", pinErrors.get(order.id) || "");
            errorBox.setAttribute("role", "alert");
            errorBox.hidden = !pinErrors.has(order.id);

            pinInput.addEventListener("input", () => {
                const cleaned = pinInput.value.replace(/\D/g, "").slice(0, 4);
                if (pinInput.value !== cleaned) pinInput.value = cleaned;
                pinDrafts.set(order.id, cleaned);
                if (pinErrors.has(order.id)) {
                    pinErrors.delete(order.id);
                    errorBox.textContent = "";
                    errorBox.hidden = true;
                }
            });

            handoff.addEventListener("submit", (event) => {
                event.preventDefault();
                verifyOrderPickup(order, pinInput.value, { pinInput, verifyBtn, errorBox });
            });

            row.append(label, pinInput, verifyBtn);
            handoff.append(row, errorBox);
            footer.append(handoff);
        }
    }
    card.append(footer);
    return card;
}

function renderQueueView() {
    const list = byId("staff-orders");
    const search = byId("queue-search").value.trim();
    const activeOrders = allOrders
        .filter((order) => isActiveStatus(order.status))
        .sort((a, b) => a.id - b.id);

    const visible = activeOrders.filter((order) =>
        (queueFilter === "ALL_ACTIVE" || order.status === queueFilter) && matchesSearch(order, search));

    for (const control of byId("staff-queue-filters").querySelectorAll("[data-queue-filter]")) {
        control.setAttribute("aria-pressed", String(control.dataset.queueFilter === queueFilter));
    }

    const count = byId("staff-queue-count");
    count.textContent = visible.length + (visible.length === 1 ? " active order" : " active orders");
    count.hidden = false;

    list.replaceChildren(...visible.map(buildOrderCard));
    if (!visible.length) {
        const empty = element("div", "order-empty panel");
        const heading = activeOrders.length ? "No active orders match this filter." : "The order queue is clear.";
        empty.append(element("h3", "", heading));
        if (!activeOrders.length) {
            empty.append(button("+ Take a counter order", "primary", () => switchView("take-order")));
        }
        list.append(empty);
    }
}

function renderHistoryView() {
    const list = byId("staff-history-orders");
    const search = byId("history-search").value.trim();

    for (const control of byId("staff-history-filters").querySelectorAll("[data-history-filter]")) {
        control.setAttribute("aria-pressed", String(control.dataset.historyFilter === historyFilter));
    }

    const visible = allOrders.filter((order) =>
        (historyFilter === "ALL" || order.status === historyFilter) && matchesSearch(order, search));

    const summary = byId("staff-history-summary");
    const totalRevenue = visible
        .filter((order) => order.status !== "CANCELLED")
        .reduce((sum, order) => sum + Number(order.total || 0), 0);
    summary.textContent = `${visible.length} ${visible.length === 1 ? "order" : "orders"} · Non-cancelled total ${money.format(totalRevenue)}`;
    summary.hidden = false;

    list.replaceChildren(...visible.map(buildOrderCard));
    if (!visible.length) {
        const empty = element("div", "order-empty panel");
        empty.append(element("h3", "", allOrders.length ? "No orders match this filter." : "No orders recorded yet."));
        list.append(empty);
    }
}

function renderOrdersViews() {
    const activeEl = document.activeElement;
    const focusedPinOrderId = activeEl?.dataset?.pinInput || null;
    const focusedViewContainer = focusedPinOrderId
        ? (activeEl.closest("#staff-orders") ? "staff-orders" : activeEl.closest("#staff-history-orders") ? "staff-history-orders" : null)
        : null;
    const selectionStart = focusedPinOrderId ? activeEl.selectionStart : null;

    renderMetrics();
    renderQueueView();
    renderHistoryView();

    if (focusedPinOrderId && focusedViewContainer) {
        const replacement = byId(focusedViewContainer)?.querySelector(`[data-pin-input="${focusedPinOrderId}"]`);
        if (replacement && !replacement.disabled) {
            replacement.focus({ preventScroll: true });
            if (selectionStart !== null) {
                replacement.setSelectionRange(selectionStart, selectionStart);
            }
        }
    }
}

function storeOrders(next) {
    const snapshot = JSON.stringify(next);
    if (snapshot !== ordersSnapshot) {
        ordersSnapshot = snapshot;
        allOrders = next;
        renderOrdersViews();
    }
}

async function refreshOrders() {
    if (!user || updating || verifyingOrders.size > 0 || ordersRequest) return;
    const owner = user;
    const version = requestVersion;
    const pending = request("staff/orders");
    ordersRequest = pending;
    byId("refresh-orders").disabled = true;
    byId("refresh-history").disabled = true;
    if (!ordersSnapshot) {
        byId("staff-orders").setAttribute("aria-busy", "true");
        byId("staff-orders").replaceChildren(element("p", "order-state order-loading", "Loading orders…"));
    }
    try {
        const next = await pending;
        if (owner === user && version === requestVersion) storeOrders(next);
    } catch (error) {
        failure(error);
        if (!ordersSnapshot) {
            byId("staff-orders").replaceChildren(element("p", "order-state", "Orders unavailable. Use Refresh to try again."));
        }
    } finally {
        if (ordersRequest === pending) {
            ordersRequest = null;
            byId("staff-orders").removeAttribute("aria-busy");
        }
        byId("refresh-orders").disabled = false;
        byId("refresh-history").disabled = false;
    }
}

async function changeOrderStatus(order, targetStatus) {
    if (updating) return;
    updating = true;
    requestVersion++;
    notice();
    renderOrdersViews();
    try {
        const changed = await request("staff/orders/" + order.id + "/status", {
            method: "POST",
            data: { status: targetStatus, expectedStatus: order.status }
        });
        const next = allOrders.map((prev) => (prev.id === changed.id ? changed : prev));
        storeOrders(next);
        notice(changed.token + " · " + statuses[changed.status].label);
    } catch (error) {
        failure(error);
    } finally {
        updating = false;
        renderOrdersViews();
        refreshOrders();
    }
}

async function verifyOrderPickup(order, rawPin, controls) {
    if (updating || verifyingOrders.has(order.id)) return;
    const pin = String(rawPin || "").trim();
    if (!/^\d{4}$/.test(pin)) {
        const message = "Enter the 4-digit pickup PIN.";
        pinErrors.set(order.id, message);
        controls.errorBox.textContent = message;
        controls.errorBox.hidden = false;
        controls.pinInput.focus();
        return;
    }

    verifyingOrders.add(order.id);
    requestVersion++;
    notice();
    pinErrors.delete(order.id);
    controls.errorBox.textContent = "";
    controls.errorBox.hidden = true;
    controls.verifyBtn.disabled = true;
    controls.verifyBtn.textContent = "Verifying…";
    controls.pinInput.disabled = true;

    try {
        const updated = await request(`staff/orders/${order.id}/verify-pickup`, {
            method: "POST",
            data: { pin }
        });
        pinDrafts.delete(order.id);
        pinErrors.delete(order.id);
        const next = allOrders.map((prev) => (prev.id === updated.id ? updated : prev));
        storeOrders(next);
        notice(`${updated.token} · Verified and handed off`);
    } catch (error) {
        pinErrors.set(order.id, error.message);
    } finally {
        verifyingOrders.delete(order.id);
        renderOrdersViews();
        refreshOrders();
    }
}

function showQrFeedback(message = "", error = false) {
    const box = byId("qr-scan-feedback");
    box.textContent = message;
    box.classList.toggle("error", error);
    box.hidden = !message;
}

async function stopQrScanner() {
    const scanner = qrScanner;
    const wasScanning = qrScanning;
    qrScanner = null;
    qrScanning = false;
    qrProcessing = false;
    if (!scanner) return;
    try {
        if (wasScanning) {
            await scanner.stop();
        }
    } catch {
        // Ignore stop errors if stream already ended
    }
    try {
        scanner.clear();
    } catch {
        // Ignore DOM clear errors
    }
}

async function handleQrDecoded(decodedText) {
    if (qrProcessing) return;
    let payload = null;
    try {
        payload = JSON.parse(decodedText);
    } catch {
        payload = null;
    }
    const orderId = Number(payload?.orderId);
    const pin = typeof payload?.pin === "string" ? payload.pin.trim() : "";
    if (!Number.isInteger(orderId) || orderId <= 0 || !/^\d{4}$/.test(pin)) {
        qrProcessing = true;
        showQrFeedback("Unrecognized QR code. Ask the student to show their UniDine pickup QR.", true);
        setTimeout(() => { qrProcessing = false; }, 1200);
        return;
    }

    qrProcessing = true;
    requestVersion++;
    showQrFeedback();
    byId("qr-scan-status").textContent = "Verifying pickup…";
    try {
        const updated = await request(`staff/orders/${orderId}/verify-pickup`, {
            method: "POST",
            data: { pin }
        });
        pinDrafts.delete(updated.id);
        pinErrors.delete(updated.id);
        const next = allOrders.map((prev) => (prev.id === updated.id ? updated : prev));
        storeOrders(next);
        await stopQrScanner();
        showQrFeedback(`Verified ${updated.token} — order marked delivered.`, false);
        byId("qr-scan-status").textContent = "Handoff complete";
        byId("scan-qr-again").hidden = false;
        notice(`${updated.token} · Verified via QR and handed off`);
        refreshOrders();
    } catch (error) {
        showQrFeedback(error.message, true);
        byId("qr-scan-status").textContent = "Camera active — try scanning again";
        setTimeout(() => { qrProcessing = false; }, 1500);
    }
}

function describeCameraError(error) {
    const name = error?.name || "";
    const msg = String(error?.message || error || "");
    if (name === "NotAllowedError" || name === "PermissionDeniedError" || /permission|denied|notallowed/i.test(msg)) {
        return "Camera permission was denied. Allow camera access in your browser settings or enter the 4-digit PIN manually.";
    }
    if (name === "NotFoundError" || /notfound|no camera|requested device not found/i.test(msg)) {
        return "No camera was detected on this device. Enter the 4-digit PIN manually on the order card.";
    }
    if (!window.isSecureContext) {
        return "Camera access requires HTTPS or localhost. Enter the 4-digit PIN manually on the order card.";
    }
    return "Could not start the camera. Enter the 4-digit PIN manually on the order card.";
}

async function startQrScanner() {
    await stopQrScanner();
    showQrFeedback();
    byId("scan-qr-again").hidden = true;
    byId("qr-scan-status").textContent = "Starting camera…";

    if (typeof Html5Qrcode !== "function") {
        showQrFeedback("QR scanner library failed to load. Enter the 4-digit PIN manually.", true);
        byId("qr-scan-status").textContent = "Scanner unavailable";
        return;
    }
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
        showQrFeedback(describeCameraError(new Error("Camera API unavailable")), true);
        byId("qr-scan-status").textContent = "Camera unavailable";
        return;
    }

    const scanner = new Html5Qrcode("qr-reader");
    qrScanner = scanner;
    try {
        await scanner.start(
            { facingMode: "environment" },
            { fps: 10, qrbox: { width: 220, height: 220 } },
            handleQrDecoded,
            () => {}
        );
        if (!byId("qr-scan-dialog").open) {
            await stopQrScanner();
            return;
        }
        qrScanning = true;
        byId("qr-scan-status").textContent = "Camera active — align QR code inside the frame";
    } catch (error) {
        qrScanner = null;
        qrScanning = false;
        showQrFeedback(describeCameraError(error), true);
        byId("qr-scan-status").textContent = "Camera unavailable";
    }
}

function openQrScanner() {
    const dialog = byId("qr-scan-dialog");
    if (!dialog.open) dialog.showModal();
    startQrScanner();
}

// --- Take Counter Order (POS) ---

function renderPosMenu() {
    const container = byId("pos-menu-items");
    const categoriesNav = byId("pos-menu-categories");
    const search = byId("pos-menu-search").value.trim().toLocaleLowerCase("en-IN");
    for (const option of byId("pos-diet-toggle").querySelectorAll("[data-diet-filter]")) {
        option.setAttribute("aria-pressed", String(option.dataset.dietFilter === posDietFilter));
    }
    const availableItems = staffMenu.filter((item) => item.available
        && (posDietFilter === "ALL" || (posDietFilter === "VEG" ? item.veg !== false : item.veg === false)));

    container.replaceChildren();
    categoriesNav.replaceChildren();
    categoriesNav.hidden = !availableItems.length;

    if (!availableItems.length) {
        container.append(element("p", "panel menu-state empty", "No matching dishes are available right now."));
        return;
    }

    const groups = groupMenuByCategory(availableItems);
    if (!groups.get(posCategory)?.length) posCategory = "";

    for (const category of ["", ...groups.keys()]) {
        if (category && !groups.get(category).length) continue;
        const filter = button(category || "All dishes", "category-filter", () => {
            posCategory = category;
            renderPosMenu();
        });
        filter.setAttribute("aria-pressed", String(category === posCategory));
        categoriesNav.append(filter);
    }

    let shown = 0;
    for (const [category, items] of groups) {
        if (posCategory && category !== posCategory) continue;
        const visible = items.filter((item) =>
            [item.name, category].some((value) => value?.toLocaleLowerCase("en-IN").includes(search)));
        if (!visible.length) continue;
        shown += visible.length;
        const section = element("section", "menu-category");
        section.append(element("h3", "menu-category-heading", category));
        const grid = element("div", "menu-grid");
        for (const item of visible) {
            const card = element("article", "panel menu-card");
            const content = element("div", "menu-card-content");
            const headerRow = element("div", "cart-line-details");
            const titleRow = element("div", "dish-title-row");
            titleRow.append(dietBadge(item.veg), element("h4", "", item.name));
            headerRow.append(titleRow);
            const qty = counterTicket.get(item.id) || 0;
            if (qty > 0) headerRow.append(element("span", "pos-card-qty", qty + " in ticket"));
            const action = element("div", "menu-action");
            const addBtn = button("+ Add", "primary", () => changeTicketQuantity(item.id, 1));
            addBtn.setAttribute("aria-label", "Add " + item.name + " to counter order");
            action.append(element("strong", "price", money.format(item.price)), addBtn);
            content.append(headerRow, action);
            card.append(foodPhoto(item.name), content);
            grid.append(card);
        }
        section.append(grid);
        container.append(section);
    }
    if (!shown) {
        const empty = element("div", "panel menu-state empty");
        empty.append(
            element("h3", "", "No matching dishes"),
            button("Clear filters", "outline", () => {
                byId("pos-menu-search").value = "";
                posCategory = "";
                posDietFilter = "ALL";
                renderPosMenu();
            })
        );
        container.append(empty);
    }
}

function renderTicket() {
    const list = byId("ticket-items");
    list.replaceChildren();
    let cents = 0;
    let units = 0;
    if (!counterTicket.size) {
        list.append(byId("empty-ticket").content.cloneNode(true));
    }
    for (const [id, quantity] of counterTicket) {
        const item = staffMenu.find((candidate) => candidate.id === id);
        if (!item) continue;
        const row = element("li", "cart-item");
        const lineAmount = Math.round(Number(item.price) * 100) * quantity;
        const details = element("div", "cart-line-details");
        const product = element("div", "cart-product");
        const info = element("div", "cart-product-info");
        info.append(element("strong", "", item.name), element("span", "", money.format(item.price) + " each"));
        product.append(foodPhoto(item.name), info);
        details.append(product, element("strong", "price", money.format(lineAmount / 100)));

        const controls = element("div", "cart-item-controls");
        const stepper = element("div", "stepper");
        const dec = button("−", "outline", () => changeTicketQuantity(id, -1));
        const inc = button("+", "outline", () => changeTicketQuantity(id, 1));
        dec.setAttribute("aria-label", "Decrease quantity of " + item.name);
        inc.setAttribute("aria-label", "Increase quantity of " + item.name);
        stepper.append(dec, element("span", "", quantity), inc);
        const remove = button("Remove", "cart-remove", () => changeTicketQuantity(id, -quantity));
        controls.append(stepper, remove);
        row.append(details, controls);
        list.append(row);
        cents += lineAmount;
        units += quantity;
    }
    const itemCount = units + (units === 1 ? " item" : " items");
    byId("ticket-count").textContent = itemCount;
    byId("ticket-total").textContent = money.format(cents / 100);
    byId("submit-counter-order").disabled = !counterTicket.size || updating;
    byId("clear-ticket").disabled = !counterTicket.size || updating;
}

function changeTicketQuantity(id, delta) {
    if (updating) return;
    const quantity = (counterTicket.get(id) || 0) + delta;
    if (quantity > 99 || (counterTicket.size >= 50 && !counterTicket.has(id))) {
        notice("An order can contain up to 50 different items and 99 units of each item.", true);
        return;
    }
    notice();
    if (quantity < 1) counterTicket.delete(id);
    else counterTicket.set(id, quantity);
    renderTicket();
    renderPosMenu();
}

async function submitCounterOrder() {
    if (updating || !counterTicket.size) return;
    updating = true;
    requestVersion++;
    renderTicket();
    notice();
    try {
        const items = [...counterTicket].map(([menuItemId, quantity]) => ({ menuItemId, quantity }));
        const studentEmail = byId("ticket-student-email").value.trim() || null;
        const created = await request("staff/orders", {
            method: "POST",
            data: { items, studentEmail, initialStatus: initialCounterStatus }
        });
        counterTicket.clear();
        byId("ticket-student-email").value = "";
        updateCustomerHint();
        renderPosMenu();
        storeOrders([created, ...allOrders.filter((prev) => prev.id !== created.id)]);
        notice(`Counter order ${created.token} created (${statuses[created.status].label}).`);
    } catch (error) {
        failure(error);
    } finally {
        updating = false;
        renderTicket();
        refreshOrders();
    }
}

function updateCustomerHint() {
    const value = byId("ticket-student-email").value.trim();
    byId("clear-student-email").hidden = !value;
    byId("ticket-customer-hint").textContent = value
        ? `Order will be linked to ${value}.`
        : "Recorded as a walk-in counter order.";
}

async function searchStudents(query) {
    try {
        const students = await request("staff/students?q=" + encodeURIComponent(query));
        const list = byId("student-suggestions");
        list.replaceChildren(...students.map((s) => {
            const option = document.createElement("option");
            option.value = s.email;
            option.label = `${s.name} (${s.email})`;
            return option;
        }));
    } catch {
        // Ignore suggestion lookup errors
    }
}

// --- Menu Availability Management ---

function renderManageMenu() {
    const container = byId("manage-menu-list");
    const search = byId("manage-menu-search").value.trim().toLocaleLowerCase("en-IN");
    container.replaceChildren();

    if (!staffMenu.length) {
        container.append(element("p", "panel menu-state empty", "No menu items found."));
        return;
    }

    const groups = groupMenuByCategory(staffMenu);
    let shown = 0;
    for (const [category, items] of groups) {
        const visible = items.filter((item) =>
            [item.name, category].some((value) => value?.toLocaleLowerCase("en-IN").includes(search)));
        if (!visible.length) continue;
        shown += visible.length;

        const section = element("section", "menu-category");
        section.append(element("h3", "menu-category-heading", category));
        const grid = element("div", "manage-menu-grid");
        for (const item of visible) {
            const card = element("article", "panel manage-menu-card" + (item.available ? "" : " sold-out"));
            const info = element("div", "manage-menu-item-info");
            const text = element("div", "manage-menu-item-text");
            const titleRow = element("div", "dish-title-row");
            titleRow.append(dietBadge(item.veg), element("strong", "", item.name));
            text.append(titleRow, element("span", "", money.format(item.price)));
            info.append(foodPhoto(item.name), text);

            const toggle = button(item.available ? "Available" : "Sold out", "outline availability-toggle",
                () => toggleMenuAvailability(item));
            toggle.setAttribute("aria-pressed", String(item.available));
            toggle.disabled = updating;
            card.append(info, toggle);
            grid.append(card);
        }
        section.append(grid);
        container.append(section);
    }
    if (!shown) {
        container.append(element("p", "panel menu-state empty", "No menu items match your filter."));
    }
}

async function toggleMenuAvailability(item) {
    if (updating) return;
    updating = true;
    notice();
    try {
        const updated = await request(`staff/menu/${item.id}/availability`, {
            method: "POST",
            data: { available: !item.available }
        });
        staffMenu = staffMenu.map((candidate) => (candidate.id === updated.id ? updated : candidate));
        if (!updated.available) counterTicket.delete(updated.id);
        renderManageMenu();
        renderPosMenu();
        renderTicket();
        notice(`${updated.name} marked ${updated.available ? "available" : "sold out"}.`);
    } catch (error) {
        failure(error);
    } finally {
        updating = false;
    }
}

async function loadStaffMenu() {
    if (!user) return;
    byId("refresh-pos-menu").disabled = true;
    byId("refresh-manage-menu").disabled = true;
    try {
        const items = await request("staff/menu");
        const snapshot = JSON.stringify(items);
        if (snapshot !== menuSnapshot) {
            menuSnapshot = snapshot;
            staffMenu = items;
            const availableIds = new Set(staffMenu.filter((i) => i.available).map((i) => i.id));
            for (const id of [...counterTicket.keys()]) {
                if (!availableIds.has(id)) counterTicket.delete(id);
            }
            renderPosMenu();
            renderTicket();
            renderManageMenu();
            if (editingOrder) renderEditDialog();
        }
    } catch (error) {
        failure(error);
    } finally {
        byId("refresh-pos-menu").disabled = false;
        byId("refresh-manage-menu").disabled = false;
    }
}

// --- Edit Order Items Dialog ---

async function openEditDialog(order) {
    editingOrder = order;
    editItems.clear();
    byId("edit-dialog-error").hidden = true;
    byId("edit-menu-search").value = "";
    byId("edit-dialog-title").textContent = `Edit ${order.token}`;
    byId("edit-dialog-subtitle").textContent =
        `${order.counterOrder ? "Walk-in counter" : order.studentName} · ${statuses[order.status].label}`;

    if (!staffMenu.length) {
        await loadStaffMenu();
    }
    for (const line of order.items) {
        const match = staffMenu.find((m) => m.name === line.name);
        if (match) {
            editItems.set(match.id, { item: match, quantity: line.quantity });
        }
    }
    renderEditDialog();
    byId("edit-order-dialog").showModal();
}

function renderEditDialog() {
    const list = byId("edit-order-items");
    const catalog = byId("edit-menu-catalog");
    const search = byId("edit-menu-search").value.trim().toLocaleLowerCase("en-IN");
    list.replaceChildren();
    catalog.replaceChildren();

    let cents = 0;
    if (!editItems.size) {
        list.append(element("li", "cart-empty", "Add at least one item before saving."));
    }
    for (const [id, entry] of editItems) {
        const { item, quantity } = entry;
        const row = element("li", "cart-item");
        const lineAmount = Math.round(Number(item.price) * 100) * quantity;
        const details = element("div", "cart-line-details");
        details.append(
            element("strong", "", item.name),
            element("strong", "price", money.format(lineAmount / 100))
        );
        const controls = element("div", "cart-item-controls");
        const stepper = element("div", "stepper");
        const dec = button("−", "outline", () => changeEditQuantity(id, -1));
        const inc = button("+", "outline", () => changeEditQuantity(id, 1));
        stepper.append(dec, element("span", "", quantity), inc);
        const remove = button("Remove", "cart-remove", () => changeEditQuantity(id, -quantity));
        controls.append(stepper, remove);
        row.append(details, controls);
        list.append(row);
        cents += lineAmount;
    }
    byId("edit-dialog-total").textContent = money.format(cents / 100);
    byId("save-edit-dialog").disabled = !editItems.size || updating;

    const available = staffMenu.filter((item) => item.available
        && [item.name, item.category].some((v) => v?.toLocaleLowerCase("en-IN").includes(search)));
    for (const item of available) {
        const row = element("li", "edit-catalog-row");
        const info = element("div", "edit-catalog-info");
        info.append(element("strong", "", item.name), element("span", "", `${item.category} · ${money.format(item.price)}`));
        const addBtn = button("+ Add", "outline", () => changeEditQuantity(item.id, 1));
        row.append(info, addBtn);
        catalog.append(row);
    }
}

function changeEditQuantity(id, delta) {
    const existing = editItems.get(id);
    const nextQty = (existing ? existing.quantity : 0) + delta;
    if (nextQty > 99 || (!existing && editItems.size >= 50)) {
        const err = byId("edit-dialog-error");
        err.textContent = "An order can contain up to 50 different items and 99 units of each item.";
        err.hidden = false;
        return;
    }
    byId("edit-dialog-error").hidden = true;
    if (nextQty < 1) {
        editItems.delete(id);
    } else {
        const item = existing ? existing.item : staffMenu.find((m) => m.id === id);
        if (item) editItems.set(id, { item, quantity: nextQty });
    }
    renderEditDialog();
}

async function saveEditDialog() {
    if (!editingOrder || !editItems.size || updating) return;
    updating = true;
    requestVersion++;
    byId("save-edit-dialog").disabled = true;
    byId("edit-dialog-error").hidden = true;
    try {
        const items = [...editItems].map(([menuItemId, entry]) => ({
            menuItemId,
            quantity: entry.quantity
        }));
        const updated = await request(`staff/orders/${editingOrder.id}/items`, {
            method: "POST",
            data: { items }
        });
        const next = allOrders.map((prev) => (prev.id === updated.id ? updated : prev));
        storeOrders(next);
        editingOrder = null;
        byId("edit-order-dialog").close();
        notice(`Updated items for ${updated.token}.`);
    } catch (error) {
        const err = byId("edit-dialog-error");
        err.textContent = error.message;
        err.hidden = false;
    } finally {
        updating = false;
        byId("save-edit-dialog").disabled = !editItems.size;
        refreshOrders();
    }
}

// --- Event Listeners ---

for (const navBtn of document.querySelectorAll("[data-staff-view]")) {
    navBtn.addEventListener("click", () => switchView(navBtn.dataset.staffView));
}

byId("quick-take-order").addEventListener("click", () => {
    switchView("take-order");
    byId("take-order-heading").focus();
});

byId("scan-qr-button").addEventListener("click", openQrScanner);
byId("close-qr-dialog").addEventListener("click", () => byId("qr-scan-dialog").close());
byId("cancel-qr-dialog").addEventListener("click", () => byId("qr-scan-dialog").close());
byId("scan-qr-again").addEventListener("click", startQrScanner);
byId("qr-scan-dialog").addEventListener("close", () => { stopQrScanner(); });

byId("staff-queue-filters").addEventListener("click", (event) => {
    const control = event.target.closest("[data-queue-filter]");
    if (!control) return;
    queueFilter = control.dataset.queueFilter;
    renderQueueView();
});

byId("staff-history-filters").addEventListener("click", (event) => {
    const control = event.target.closest("[data-history-filter]");
    if (!control) return;
    historyFilter = control.dataset.historyFilter;
    renderHistoryView();
});

byId("queue-search").addEventListener("input", renderQueueView);
byId("history-search").addEventListener("input", renderHistoryView);
byId("pos-menu-search").addEventListener("input", renderPosMenu);
byId("pos-diet-toggle").addEventListener("click", (event) => {
    const control = event.target.closest("[data-diet-filter]");
    if (!control) return;
    const next = control.dataset.dietFilter;
    posDietFilter = (next !== "ALL" && posDietFilter === next) ? "ALL" : next;
    renderPosMenu();
});
byId("manage-menu-search").addEventListener("input", renderManageMenu);
byId("edit-menu-search").addEventListener("input", renderEditDialog);

byId("refresh-orders").addEventListener("click", () => { notice(); refreshOrders(); });
byId("refresh-history").addEventListener("click", () => { notice(); refreshOrders(); });
byId("refresh-pos-menu").addEventListener("click", () => { notice(); loadStaffMenu(); });
byId("refresh-manage-menu").addEventListener("click", () => { notice(); loadStaffMenu(); });

byId("ticket-status-toggle").addEventListener("click", (event) => {
    const control = event.target.closest("[data-initial-status]");
    if (!control) return;
    initialCounterStatus = control.dataset.initialStatus;
    for (const option of byId("ticket-status-toggle").querySelectorAll("[data-initial-status]")) {
        option.setAttribute("aria-pressed", String(option === control));
    }
});

byId("ticket-student-email").addEventListener("input", (event) => {
    updateCustomerHint();
    clearTimeout(studentLookupTimer);
    const query = event.target.value.trim();
    studentLookupTimer = setTimeout(() => searchStudents(query), 220);
});

byId("clear-student-email").addEventListener("click", () => {
    byId("ticket-student-email").value = "";
    updateCustomerHint();
});

byId("clear-ticket").addEventListener("click", () => {
    counterTicket.clear();
    renderTicket();
    renderPosMenu();
});

byId("submit-counter-order").addEventListener("click", submitCounterOrder);

byId("close-edit-dialog").addEventListener("click", () => {
    editingOrder = null;
    byId("edit-order-dialog").close();
});
byId("cancel-edit-dialog").addEventListener("click", () => {
    editingOrder = null;
    byId("edit-order-dialog").close();
});
byId("edit-order-dialog").addEventListener("close", () => {
    editingOrder = null;
});
byId("save-edit-dialog").addEventListener("click", saveEditDialog);

byId("sign-out").addEventListener("click", async () => {
    if (updating) return;
    const control = byId("sign-out");
    control.disabled = true;
    notice();
    try {
        await request("auth/logout", { method: "POST" });
        window.location.replace("index.html?role=staff");
    } catch (error) {
        failure(error);
        control.disabled = false;
    }
});

// --- Bootstrap Staff Session ---

request("auth/session").then((session) => {
    if (!session?.user) {
        window.location.replace("index.html?role=staff");
        return;
    }
    if (session.user.role !== "STAFF") {
        window.location.replace("index.html");
        return;
    }
    user = session.user;
    csrfToken = session.csrfToken;
    byId("staff-loading").hidden = true;
    byId("staff-dashboard").hidden = false;
    byId("account").hidden = false;
    byId("account-name").textContent = user.name;
    byId("account-initial").textContent = user.name.trim().slice(0, 1).toUpperCase();
    renderTicket();
    refreshOrders();
    loadStaffMenu();
    searchStudents("");
}).catch((error) => {
    byId("staff-loading").hidden = true;
    failure(error);
});

setInterval(() => {
    if (document.visibilityState === "visible" && user && !updating && verifyingOrders.size === 0) {
        refreshOrders();
    }
}, 5000);
