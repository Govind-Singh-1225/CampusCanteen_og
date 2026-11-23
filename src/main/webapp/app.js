"use strict";

const byId = (id) => document.getElementById(id);
const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const dateTime = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" });
const cart = new Map();
const menuCategoryOrder = ["Breakfast", "Snacks", "Meals", "Drinks", "Desserts"];
// Names follow each photo grid from left to right and top to bottom.
const photoSheets = [
    {
        file: "menu-grid.jpg", columns: 4, names: [
            "Aloo Samosa", "Paneer Grilled Sandwich", "Veg Poha", "Chole Rice Bowl",
            "Paneer Paratha", "Masala Chai", "Cold Coffee", "Veg Hakka Noodles",
            "Idli Sambar", "Khaman Dhokla", "Mango Lassi", "Gulab Jamun"
        ]
    },
    {
        file: "menu-grid-extra-1.jpg", columns: 3, names: [
            "Masala Dosa", "Aloo Paratha", "Masala Omelette Toast",
            "Veg Puff", "Steamed Veg Momos", "Masala Fries",
            "Veg Burger", "Spinach Corn Sandwich", "Rajma Rice Bowl"
        ]
    },
    {
        file: "menu-grid-extra-2.jpg", columns: 3, names: [
            "Paneer Tikka Wrap", "Dal Tadka Rice Bowl", "Veg Biryani",
            "Lemon Iced Tea", "Fresh Lime Soda", "Sweet Lassi",
            "Chocolate Brownie", "Fruit Custard", "Rasmalai"
        ]
    }
];
const foodPhotos = new Map(photoSheets.flatMap(({ file, columns, names }) =>
    names.map((name, tile) => [name, { file, columns, rows: names.length / columns, tile }])));
const statuses = {
    PLACED: { label: "Placed", next: "PREPARING", action: "Start preparing" },
    PREPARING: { label: "Preparing", next: "READY", action: "Mark ready" },
    READY: { label: "Ready for pickup", next: "DELIVERED", action: "Mark delivered" },
    DELIVERED: { label: "Delivered" },
    CANCELLED: { label: "Cancelled" }
};
let user = null;
let csrfToken = null;
let menu = [];
let orders = [];
let orderSnapshot = "";
let updating = false;
let requestVersion = 0;
let queueRequest = null;

function element(tag, className, content) {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = content ?? "";
    return node;
}

function notice(message = "", error = false) {
    const box = byId("notice");
    box.textContent = message;
    box.classList.toggle("error", error);
    box.hidden = !message;
}

function failure(error) {
    notice(error.message, true);
}

async function request(path, { method = "GET", data } = {}) {
    const owner = user;
    const headers = { Accept: "application/json" };
    if (data !== undefined) headers["Content-Type"] = "application/json";
    if (method !== "GET" && csrfToken) headers["X-CSRF-Token"] = csrfToken;
    let response;
    try {
        response = await fetch("api/" + path, {
            method, headers, body: data === undefined ? undefined : JSON.stringify(data),
            cache: "no-store", credentials: "same-origin"
        });
    } catch {
        throw new Error("Could not reach the canteen server. Check your connection and try again.");
    }
    const payload = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) {
        if (response.status === 401 && owner && owner === user) {
            showSession(null);
            throw new Error("Your session expired. Sign in again.");
        }
        throw new Error(payload?.error || (response.status === 403
            ? "Your account does not have access to this action."
            : "The canteen server could not complete this request."));
    }
    if (payload === null && response.status !== 204) {
        throw new Error("The canteen server returned an unexpected response.");
    }
    return payload;
}

function button(text, className, action) {
    const control = element("button", "button " + className, text);
    control.type = "button";
    control.addEventListener("click", action);
    return control;
}

function foodPhoto(name) {
    const tileInfo = foodPhotos.get(name);
    const photo = element("div", "food-photo");
    // The item name is read alongside the decorative photo.
    photo.setAttribute("aria-hidden", "true");
    if (!tileInfo) {
        photo.classList.add("food-photo-placeholder");
        photo.textContent = "🍽";
    } else {
        const { file, columns, rows, tile } = tileInfo;
        photo.classList.add("food-photo-tile");
        photo.style.setProperty("--photo-sheet", `url("assets/${file}")`);
        photo.style.setProperty("--photo-size", `${columns * 100}% ${rows * 100}%`);
        photo.style.setProperty("--photo-x", ((tile % columns) * 100 / (columns - 1)) + "%");
        photo.style.setProperty("--photo-y", (Math.floor(tile / columns) * 100 / (rows - 1)) + "%");
    }
    return photo;
}

function menuCard(item) {
    const card = element("article", "panel menu-card");
    const content = element("div", "menu-card-content");
    const action = element("div", "menu-action");
    const add = button("Add", "outline", () => changeQuantity(item.id, 1));
    add.setAttribute("aria-label", "Add " + item.name + " to cart");
    add.dataset.focusKey = "add:" + item.id;
    action.append(element("strong", "price", money.format(item.price)), add);
    content.append(element("h4", "", item.name), action);
    card.append(foodPhoto(item.name), content);
    return card;
}

function renderMenu() {
    const list = byId("menu-items");
    const navigation = byId("menu-categories");
    list.replaceChildren();
    navigation.replaceChildren();
    navigation.hidden = !menu.length;
    if (!menu.length) {
        list.append(element("p", "empty", "No menu items are available right now."));
        return;
    }

    const groups = new Map(menuCategoryOrder.map((category) => [category, []]));
    for (const item of menu) {
        const category = item.category?.trim() || "Other";
        if (!groups.has(category)) groups.set(category, []);
        groups.get(category).push(item);
    }
    for (const [category, items] of groups) {
        if (!items.length) continue;
        const heading = element("h3", "menu-category-heading", category);
        heading.id = "menu-category-" + navigation.childElementCount;
        heading.tabIndex = -1;
        const link = element("a", "category-link", category);
        link.href = "#" + heading.id;
        navigation.append(link);
        const section = element("section", "menu-category");
        section.setAttribute("aria-labelledby", heading.id);
        const grid = element("div", "menu-grid");
        grid.append(...items.map(menuCard));
        section.append(heading, grid);
        list.append(section);
    }
}

function renderCart() {
    const list = byId("cart-items");
    const focused = list.contains(document.activeElement) ? document.activeElement.dataset.focusKey : null;
    list.replaceChildren();
    let cents = 0;
    if (!cart.size) list.append(element("li", "empty", "Your cart is empty."));
    for (const [id, quantity] of cart) {
        const item = menu.find((candidate) => candidate.id === id);
        const row = element("li", "cart-item");
        const stepper = element("div", "stepper");
        const decrease = button("−", "outline", () => changeQuantity(id, -1));
        const increase = button("+", "outline", () => changeQuantity(id, 1));
        decrease.setAttribute("aria-label", "Decrease quantity of " + item.name);
        increase.setAttribute("aria-label", "Increase quantity of " + item.name);
        decrease.dataset.focusKey = "decrease:" + id;
        increase.dataset.focusKey = "increase:" + id;
        stepper.append(decrease, element("span", "", quantity), increase);
        const product = element("div", "cart-product");
        product.append(foodPhoto(item.name), element("strong", "", item.name));
        row.append(product, stepper);
        list.append(row);
        cents += Math.round(Number(item.price) * 100) * quantity;
    }
    byId("cart-total").textContent = money.format(cents / 100);
    byId("place-order").disabled = !cart.size || updating;
    if (focused) {
        const controls = [...document.querySelectorAll("[data-focus-key]")];
        (controls.find((control) => control.dataset.focusKey === focused)
            || controls.find((control) => control.dataset.focusKey === "add:" + focused.split(":")[1]))?.focus();
    }
}

function changeQuantity(id, delta) {
    if (updating) return;
    const quantity = (cart.get(id) || 0) + delta;
    if (quantity > 99 || (cart.size >= 50 && !cart.has(id))) {
        notice("An order can contain up to 50 different items and 99 units of each item.", true);
        return;
    }
    notice();
    if (quantity < 1) cart.delete(id);
    else cart.set(id, quantity);
    renderCart();
}

async function loadMenu() {
    const owner = user;
    const refresh = byId("refresh-menu");
    if (refresh.disabled) return;
    refresh.disabled = true;
    byId("menu-items").setAttribute("aria-busy", "true");
    if (!menu.length) {
        byId("menu-categories").hidden = true;
        byId("menu-items").replaceChildren(element("p", "empty", "Loading menu…"));
    }
    try {
        const items = await request("menu");
        if (owner !== user) return;
        menu = items;
        const available = new Set(menu.map((item) => item.id));
        const unavailable = [...cart.keys()].filter((id) => !available.has(id));
        for (const id of unavailable) cart.delete(id);
        if (unavailable.length) notice("Items that are no longer available were removed from your cart.");
        renderMenu();
        renderCart();
    } catch (error) {
        if (!menu.length) byId("menu-items").replaceChildren(element("p", "empty", "Menu unavailable. Use Refresh menu to try again."));
        failure(error);
    } finally {
        byId("menu-items").removeAttribute("aria-busy");
        refresh.disabled = false;
    }
}

function renderOrders() {
    const staff = user?.role === "STAFF";
    const list = byId(staff ? "staff-orders" : "student-orders");
    const focused = list.contains(document.activeElement) ? document.activeElement.dataset.orderAction : null;
    list.replaceChildren();
    if (!orders.length) {
        list.append(element("p", "empty", staff ? "No active orders." : "You have not placed any orders yet."));
    }
    for (const order of orders) {
        const state = statuses[order.status] || { label: order.status };
        const card = element("article", "panel order-card");
        const summary = element("div", "");
        const badge = element("span", "status " + order.status.toLowerCase(), state.label);
        const date = new Date(order.createdAt);
        summary.append(element("h3", "token", order.token), badge);
        if (!Number.isNaN(date.getTime())) summary.append(element("p", "", dateTime.format(date)));
        const details = element("div", "");
        const lines = element("ul", "order-items");
        for (const item of order.items) {
            lines.append(element("li", "", item.quantity + " × " + item.name + " · " + money.format(item.unitPrice) + " each"));
        }
        details.append(lines, element("strong", "price", money.format(order.total)));
        card.append(summary, details);
        if (staff ? state.next : order.status === "PLACED") {
            const action = button(staff ? state.action : "Cancel order", staff ? "primary" : "outline",
                () => updateOrder(order, staff ? state.next : null));
            action.dataset.orderAction = order.id;
            action.setAttribute("aria-label", action.textContent + " " + order.token);
            card.append(action);
        }
        list.append(card);
    }
    if (focused) {
        const action = [...list.querySelectorAll("[data-order-action]")].find((node) => node.dataset.orderAction === focused);
        (action || byId(staff ? "refresh-queue" : "refresh-orders")).focus();
    }
}

function storeOrders(next) {
    const snapshot = JSON.stringify(next);
    if (snapshot !== orderSnapshot) {
        orderSnapshot = snapshot;
        orders = next;
        renderOrders();
    }
}

async function refreshOrders() {
    if (!user || updating || queueRequest) return;
    const owner = user;
    const version = requestVersion;
    const staff = owner.role === "STAFF";
    const refresh = byId(staff ? "refresh-queue" : "refresh-orders");
    const list = byId(staff ? "staff-orders" : "student-orders");
    const pending = request(staff ? "staff/queue" : "orders");
    queueRequest = pending;
    refresh.disabled = true;
    if (!orderSnapshot) list.replaceChildren(element("p", "empty", "Loading orders…"));
    try {
        const next = await pending;
        if (owner === user && version === requestVersion) storeOrders(next);
    } catch (error) {
        if (owner === user || !user) failure(error);
        if (!orderSnapshot && owner === user) list.replaceChildren(element("p", "empty", "Orders unavailable. Use Refresh to try again."));
    } finally {
        if (queueRequest === pending) queueRequest = null;
        refresh.disabled = false;
    }
}

function switchStudentView(showOrders) {
    byId("menu-view").hidden = showOrders;
    byId("orders-view").hidden = !showOrders;
    byId(showOrders ? "orders-nav" : "menu-nav").setAttribute("aria-current", "page");
    byId(showOrders ? "menu-nav" : "orders-nav").removeAttribute("aria-current");
}

async function placeOrder() {
    if (updating || !cart.size) return;
    updating = true;
    requestVersion++;
    renderCart();
    notice();
    try {
        const items = [...cart].map(([menuItemId, quantity]) => ({ menuItemId, quantity }));
        const order = await request("orders", { method: "POST", data: { items } });
        cart.clear();
        switchStudentView(true);
        storeOrders([order, ...orders.filter((previous) => previous.id !== order.id)]);
        byId("orders-heading").focus();
        notice("Order placed. Your pickup token is " + order.token + ".");
    } catch (error) {
        failure(error);
    } finally {
        updating = false;
        renderCart();
        if (user && !byId("orders-view").hidden) refreshOrders();
    }
}

async function updateOrder(order, status) {
    if (updating) return;
    updating = true;
    requestVersion++;
    notice();
    const staff = Boolean(status);
    const list = byId(staff ? "staff-orders" : "student-orders");
    for (const control of list.querySelectorAll("button")) control.disabled = true;
    try {
        const path = staff ? "staff/orders/" + order.id + "/status" : "orders/" + order.id + "/cancel";
        const changed = await request(path, { method: "POST", data: staff ? { status } : undefined });
        const next = changed.status === "DELIVERED" && staff
            ? orders.filter((previous) => previous.id !== changed.id)
            : orders.map((previous) => previous.id === changed.id ? changed : previous);
        storeOrders(next);
        notice(order.token + " · " + statuses[changed.status].label);
    } catch (error) {
        failure(error);
    } finally {
        updating = false;
        for (const control of list.querySelectorAll("button")) control.disabled = false;
        refreshOrders();
    }
}

function setPasswordVisibility(control, visible) {
    byId(control.getAttribute("aria-controls")).type = visible ? "text" : "password";
    control.setAttribute("aria-label", visible ? "Hide password" : "Show password");
    control.toggleAttribute("data-visible", visible);
}

function toggleAuth(registering, focus = false) {
    byId("sign-in-form").hidden = registering;
    byId("register-form").hidden = !registering;
    byId("auth-heading").textContent = registering ? "Create student account" : "Sign in";
    byId("auth-toggle").textContent = registering ? "Back to sign in" : "Create a student account";
    for (const control of document.querySelectorAll(".password-toggle")) setPasswordVisibility(control, false);
    if (focus) byId(registering ? "register-form" : "sign-in-form").querySelector("input").focus();
}

function showSession(session) {
    user = session?.user || null;
    csrfToken = session?.csrfToken || null;
    orders = [];
    menu = [];
    orderSnapshot = "";
    queueRequest = null;
    cart.clear();
    const staff = user?.role === "STAFF";
    byId("account").hidden = !user;
    byId("account-name").textContent = user?.name || "";
    byId("auth").hidden = Boolean(user);
    byId("staff").hidden = !staff;
    byId("student").hidden = !user || staff;
    toggleAuth(false);
    if (staff) refreshOrders();
    else if (user) {
        switchStudentView(false);
        renderCart();
        loadMenu();
    }
}

async function authenticate(event, operation) {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('button[type="submit"]');
    const visibility = form.querySelector(".password-toggle");
    const data = Object.fromEntries(new FormData(form));
    setPasswordVisibility(visibility, false);
    visibility.disabled = true;
    submit.disabled = true;
    byId("auth-toggle").disabled = true;
    notice();
    try {
        const session = await request("auth/" + operation, { method: "POST", data });
        showSession(session);
        form.reset();
        if (user) byId("sign-out").focus();
        else if (operation === "register") notice("Account created. Sign in to continue.");
    } catch (error) {
        failure(error);
    } finally {
        visibility.disabled = false;
        submit.disabled = false;
        byId("auth-toggle").disabled = false;
    }
}

byId("auth-food").append(...["Aloo Samosa", "Chole Rice Bowl", "Mango Lassi"].map(foodPhoto));
for (const control of document.querySelectorAll(".password-toggle")) {
    control.addEventListener("click", () => setPasswordVisibility(control, !control.hasAttribute("data-visible")));
}

byId("auth-toggle").addEventListener("click", () => {
    notice();
    toggleAuth(byId("register-form").hidden, true);
});
byId("sign-in-form").addEventListener("submit", (event) => authenticate(event, "login"));
byId("register-form").addEventListener("submit", (event) => authenticate(event, "register"));
byId("sign-out").addEventListener("click", async () => {
    if (updating) return;
    const control = byId("sign-out");
    control.disabled = true;
    notice();
    try {
        await request("auth/logout", { method: "POST" });
        showSession(null);
        byId("sign-in-form").querySelector("input").focus();
    } catch (error) {
        failure(error);
    } finally {
        control.disabled = false;
    }
});
byId("menu-nav").addEventListener("click", () => {
    switchStudentView(false);
    byId("menu-heading").focus();
});
byId("orders-nav").addEventListener("click", () => {
    switchStudentView(true);
    byId("orders-heading").focus();
    refreshOrders();
});
byId("refresh-menu").addEventListener("click", () => { notice(); loadMenu(); });
byId("refresh-orders").addEventListener("click", () => { notice(); refreshOrders(); });
byId("refresh-queue").addEventListener("click", () => { notice(); refreshOrders(); });
byId("place-order").addEventListener("click", placeOrder);

notice("Connecting to Campus Canteen…");
request("auth/session").then((session) => {
    notice();
    showSession(session);
}).catch((error) => {
    showSession(null);
    failure(error);
});

setInterval(() => {
    if (document.visibilityState === "visible" && user
        && (user.role === "STAFF" || !byId("orders-view").hidden)) refreshOrders();
}, 5000);
