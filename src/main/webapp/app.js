"use strict";

const byId = (id) => document.getElementById(id);
const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const dateTime = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" });
const cart = new Map();
const menuCategoryOrder = ["Breakfast", "Snacks", "Meals", "Drinks", "Desserts"];
const canteenPicks = ["Masala Dosa", "Paneer Tikka Wrap", "Mango Lassi"];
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
let activeMenuCategory = "";
let orders = [];
let orderSnapshot = "";
let orderFilter = "ALL";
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
    card.id = "dish-" + item.id;
    const content = element("div", "menu-card-content");
    const action = element("div", "menu-action");
    const add = button("+ Add", "primary", () => changeQuantity(item.id, 1));
    add.setAttribute("aria-label", "Add " + item.name + " to cart");
    add.dataset.focusKey = "add:" + item.id;
    action.append(element("strong", "price", money.format(item.price)), add);
    content.append(element("h4", "", item.name));
    if (item.description) content.append(element("p", "dish-description", item.description));
    content.append(action);
    card.append(foodPhoto(item.name), content);
    return card;
}

function renderFeaturedDishes(visible) {
    const feature = byId("featured-menu");
    feature.hidden = !visible;
    if (!visible) return;
    const selected = canteenPicks.map((name) => menu.find((item) => item.name === name)).filter(Boolean);
    const alternatives = menu.filter((item) => !selected.includes(item) && foodPhotos.has(item.name));
    const featured = [...selected, ...alternatives].slice(0, 3);
    feature.hidden = !featured.length;
    byId("featured-items").replaceChildren(...featured.map((item) => {
        const link = element("a", "featured-link");
        link.href = "#dish-" + item.id;
        const label = element("span", "featured-label");
        label.append(element("strong", "", item.name), element("span", "", money.format(item.price)));
        link.append(foodPhoto(item.name), label);
        link.addEventListener("click", (event) => {
            event.preventDefault();
            const dish = byId("dish-" + item.id);
            dish.scrollIntoView({ block: "center" });
            dish.querySelector("button").focus({ preventScroll: true });
        });
        return link;
    }));
}

function renderMenu() {
    const list = byId("menu-items");
    const navigation = byId("menu-categories");
    const count = byId("menu-count");
    const search = byId("menu-search").value.trim().toLocaleLowerCase("en-IN");
    const focusedCategory = navigation.contains(document.activeElement)
        ? document.activeElement.dataset.menuCategory : undefined;
    list.replaceChildren();
    navigation.replaceChildren();
    navigation.hidden = !menu.length;
    count.hidden = !menu.length;
    if (!menu.length) {
        renderFeaturedDishes(false);
        list.append(element("p", "panel menu-state empty", "No dishes are available right now. Check back soon."));
        return;
    }

    const groups = new Map(menuCategoryOrder.map((category) => [category, []]));
    for (const item of menu) {
        const category = item.category?.trim() || "Other";
        if (!groups.has(category)) groups.set(category, []);
        groups.get(category).push(item);
    }
    if (!groups.get(activeMenuCategory)?.length) activeMenuCategory = "";

    for (const category of ["", ...groups.keys()]) {
        if (category && !groups.get(category).length) continue;
        const filter = button(category || "All dishes", "category-filter", () => {
            activeMenuCategory = category;
            renderMenu();
        });
        filter.dataset.menuCategory = category;
        filter.setAttribute("aria-pressed", String(category === activeMenuCategory));
        navigation.append(filter);
        if (category === focusedCategory) filter.focus({ preventScroll: true });
    }

    let shown = 0;
    for (const [category, items] of groups) {
        if (activeMenuCategory && category !== activeMenuCategory) continue;
        const visible = items.filter((item) =>
            [item.name, category, item.description].some((value) => value?.toLocaleLowerCase("en-IN").includes(search)));
        if (!visible.length) continue;
        shown += visible.length;
        const heading = element("h3", "menu-category-heading", category);
        heading.id = "menu-category-" + list.childElementCount;
        heading.tabIndex = -1;
        const section = element("section", "menu-category");
        section.setAttribute("aria-labelledby", heading.id);
        const grid = element("div", "menu-grid");
        grid.append(...visible.map(menuCard));
        section.append(heading, grid);
        list.append(section);
    }
    count.textContent = `${shown} ${shown === 1 ? "dish" : "dishes"}`;
    renderFeaturedDishes(!activeMenuCategory && !search);
    if (!shown) {
        const empty = element("div", "panel menu-state empty");
        const reset = button("Clear filters", "outline", () => {
            byId("menu-search").value = "";
            activeMenuCategory = "";
            renderMenu();
            byId("menu-search").focus();
        });
        empty.append(element("h3", "", "No matching dishes"),
            element("p", "", "Try another search or choose a different category."), reset);
        list.append(empty);
    }
}

function renderCart() {
    const list = byId("cart-items");
    const focused = list.contains(document.activeElement) ? document.activeElement.dataset.focusKey : null;
    list.replaceChildren();
    let cents = 0;
    let units = 0;
    if (!cart.size) list.append(byId("empty-cart").content.cloneNode(true));
    for (const [id, quantity] of cart) {
        const item = menu.find((candidate) => candidate.id === id);
        const row = element("li", "cart-item");
        const lineAmount = Math.round(Number(item.price) * 100) * quantity;
        const rowControls = element("div", "cart-item-controls");
        const stepper = element("div", "stepper");
        const decrease = button("−", "outline", () => changeQuantity(id, -1));
        const increase = button("+", "outline", () => changeQuantity(id, 1));
        decrease.setAttribute("aria-label", "Decrease quantity of " + item.name);
        increase.setAttribute("aria-label", "Increase quantity of " + item.name);
        decrease.dataset.focusKey = "decrease:" + id;
        increase.dataset.focusKey = "increase:" + id;
        stepper.append(decrease, element("span", "", quantity), increase);
        const product = element("div", "cart-product");
        const itemInfo = element("div", "cart-product-info");
        itemInfo.append(element("strong", "", item.name), element("span", "", money.format(item.price) + " each"));
        product.append(foodPhoto(item.name), itemInfo);
        const remove = button("Remove", "cart-remove", () => changeQuantity(id, -quantity));
        remove.dataset.focusKey = "remove:" + id;
        remove.setAttribute("aria-label", "Remove " + item.name + " from cart");
        rowControls.append(stepper, remove);
        const details = element("div", "cart-line-details");
        details.append(product, element("strong", "price", money.format(lineAmount / 100)));
        row.append(details, rowControls);
        list.append(row);
        cents += lineAmount;
        units += quantity;
    }
    const total = money.format(cents / 100);
    const itemCount = units + (units === 1 ? " item" : " items");
    byId("cart-subtotal").textContent = total;
    byId("cart-total").textContent = total;
    byId("cart-count").textContent = itemCount;
    byId("cart-mobile-bar").hidden = !units;
    byId("cart-mobile-label").textContent = "View cart · " + itemCount;
    byId("cart-mobile-total").textContent = total;
    byId("place-order").disabled = !cart.size || updating;
    if (focused) {
        const controls = [...list.querySelectorAll("[data-focus-key]")];
        (controls.find((control) => control.dataset.focusKey === focused)
            || controls[0] || byId("cart-heading")).focus({ preventScroll: true });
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
        byId("menu-count").hidden = true;
        byId("featured-menu").hidden = true;
        const skeletons = element("div", "menu-grid menu-skeletons");
        skeletons.setAttribute("aria-hidden", "true");
        for (let i = 0; i < 3; i++) skeletons.append(element("div", "panel menu-skeleton"));
        byId("menu-items").replaceChildren(element("p", "menu-visually-hidden", "Loading menu…"), skeletons);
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
        if (!menu.length) byId("menu-items").replaceChildren(element("p", "panel menu-state empty", "Menu unavailable. Use Refresh menu to try again."));
        failure(error);
    } finally {
        byId("menu-items").removeAttribute("aria-busy");
        refresh.disabled = false;
    }
}

const orderSteps = [
    ["PLACED", "Order placed"],
    ["PREPARING", "Preparing"],
    ["READY", "Ready"],
    ["DELIVERED", "Picked up"]
];

function orderProgress(status) {
    const progress = element("ol", "order-progress");
    progress.setAttribute("aria-label", "Pickup progress");
    const current = orderSteps.findIndex(([key]) => key === status);
    for (const [index, [, label]] of orderSteps.entries()) {
        const step = element("li", "order-step");
        const marker = element("span", "step-marker", index < current ? "✓" : index + 1);
        marker.setAttribute("aria-hidden", "true");
        step.append(marker, element("span", "", label));
        if (index < current) step.classList.add("complete");
        if (index === current) step.setAttribute("aria-current", "step");
        progress.append(step);
    }
    return progress;
}

function orderCard(order, staff) {
    const state = statuses[order.status] || { label: order.status };
    const card = element("article", "panel order-card" + (state.next ? " active-order" : ""));
    const header = element("div", "order-card-heading");
    const summary = element("div", "order-card-title");
    const date = new Date(order.createdAt);
    summary.append(element("h3", "token", order.token));
    if (staff && order.studentName) summary.append(element("p", "order-student", order.studentName));
    if (!Number.isNaN(date.getTime())) {
        const time = element("time", "order-date", dateTime.format(date));
        time.dateTime = date.toISOString();
        summary.append(time);
    }
    header.append(summary, element("span", "status " + order.status.toLowerCase(), state.label));
    card.append(header);

    if (!staff && order.status !== "CANCELLED") card.append(orderProgress(order.status));

    const lines = element("ul", "order-items");
    for (const item of order.items) {
        const line = element("li", "order-item");
        const description = element("div", "order-item-description");
        description.append(element("strong", "", item.name),
            element("span", "", item.quantity + " × " + money.format(item.unitPrice)));
        line.append(foodPhoto(item.name), description,
            element("span", "order-line-price", money.format(item.quantity * item.unitPrice)));
        lines.append(line);
    }
    card.append(lines);

    const footer = element("div", "order-card-footer");
    const total = element("p", "order-card-total");
    total.append(element("span", "", "Total"), element("strong", "", money.format(order.total)));
    footer.append(total);
    if (staff ? state.next : order.status === "PLACED") {
        const action = button(staff ? state.action : "Cancel order", staff ? "primary" : "outline",
            () => updateOrder(order, staff ? state.next : null));
        action.dataset.orderAction = order.id;
        action.setAttribute("aria-label", action.textContent + " " + order.token);
        action.disabled = updating;
        footer.append(action);
    } else if (order.status === "READY") {
        footer.append(element("span", "pickup-note", "Show this token at the counter"));
    }
    card.append(footer);
    return card;
}

function renderOrders() {
    const staff = user?.role === "STAFF";
    const list = byId(staff ? "staff-orders" : "student-orders");
    const focused = list.contains(document.activeElement) ? document.activeElement.dataset.orderAction : null;
    const filters = byId(staff ? "staff-order-filters" : "student-order-filters");
    for (const control of filters.querySelectorAll("[data-order-filter]")) {
        control.setAttribute("aria-pressed", String(control.dataset.orderFilter === orderFilter));
    }
    if (staff) {
        byId("staff-active-count").textContent = orders.length;
        for (const status of ["PLACED", "PREPARING", "READY"]) {
            byId("staff-" + status.toLowerCase() + "-count").textContent =
                orders.filter((order) => order.status === status).length;
        }
    }
    const visible = orders.filter((order) => orderFilter === "ALL"
        || (orderFilter === "ACTIVE" ? Boolean(statuses[order.status]?.next) : order.status === orderFilter));
    if (!staff) {
        visible.sort((first, second) => Number(Boolean(statuses[second.status]?.next))
            - Number(Boolean(statuses[first.status]?.next)));
    }
    if (staff) {
        const count = byId("staff-queue-count");
        count.textContent = visible.length + (visible.length === 1 ? " order" : " orders");
        count.hidden = false;
    }
    list.replaceChildren(...visible.map((order) => orderCard(order, staff)));
    if (!visible.length) {
        const empty = element("div", "order-empty panel");
        const heading = orders.length ? "No orders match this filter." : staff ? "The queue is clear." : "No orders yet.";
        empty.append(element("h3", "", heading));
        if (!orders.length && !staff) {
            empty.append(button("Browse menu", "primary", () => byId("menu-nav").click()));
        }
        list.append(empty);
    }
    if (focused) {
        const action = [...list.querySelectorAll("[data-order-action]")].find((node) => node.dataset.orderAction === focused);
        (action || byId(staff ? "staff-queue-heading" : "orders-heading")).focus();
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
    if (!orderSnapshot) {
        list.setAttribute("aria-busy", "true");
        list.replaceChildren(element("p", "order-state order-loading", "Loading orders…"));
    }
    try {
        const next = await pending;
        if (owner === user && version === requestVersion) storeOrders(next);
    } catch (error) {
        if (owner === user || !user) failure(error);
        if (!orderSnapshot && owner === user) {
            list.replaceChildren(element("p", "order-state", "Orders unavailable. Use Refresh to try again."));
        }
    } finally {
        if (queueRequest === pending) {
            queueRequest = null;
            list.removeAttribute("aria-busy");
        }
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
        orderFilter = "ALL";
        storeOrders([order, ...orders.filter((previous) => previous.id !== order.id)]);
        byId("orders-heading").focus();
        notice("Order placed. Your pickup token is " + order.token + ".");
    } catch (error) {
        failure(error);
    } finally {
        updating = false;
        renderCart();
        if (user && !byId("orders-view").hidden) {
            renderOrders();
            refreshOrders();
        }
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
            : orders.map((previous) => previous.id === changed.id ? { ...previous, ...changed } : previous);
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
    control.querySelector("span").textContent = visible ? "Hide" : "Show";
    control.toggleAttribute("data-visible", visible);
}

function toggleAuth(registering, focus = false) {
    byId("sign-in-form").hidden = registering;
    byId("register-form").hidden = !registering;
    byId("auth-heading").textContent = registering ? "Create student account" : "Sign in";
    byId("auth-description").textContent = registering
        ? "Set up your account to order from the campus menu."
        : "Sign in to order ahead or manage the pickup queue.";
    byId("auth-toggle").textContent = registering ? "Back to sign in" : "Create a student account";
    for (const control of document.querySelectorAll(".password-toggle")) setPasswordVisibility(control, false);
    if (focus) byId(registering ? "register-form" : "sign-in-form").querySelector("input").focus();
}

function showSession(session) {
    user = session?.user || null;
    csrfToken = session?.csrfToken || null;
    orders = [];
    menu = [];
    activeMenuCategory = "";
    byId("menu-search").value = "";
    orderSnapshot = "";
    orderFilter = "ALL";
    for (const id of ["student-orders", "staff-orders"]) {
        byId(id).replaceChildren();
        byId(id).removeAttribute("aria-busy");
    }
    for (const id of ["staff-active-count", "staff-placed-count", "staff-preparing-count", "staff-ready-count"]) {
        byId(id).textContent = "–";
    }
    byId("staff-queue-count").hidden = true;
    queueRequest = null;
    cart.clear();
    const staff = user?.role === "STAFF";
    byId("account").hidden = !user;
    byId("student-nav").hidden = !user || staff;
    byId("account-name").textContent = user?.name || "";
    byId("account-initial").textContent = user?.name?.trim().slice(0, 1).toUpperCase() || "";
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
    if (operation === "login") data.rememberMe = byId("remember-browser").checked;
    setPasswordVisibility(visibility, false);
    if (operation === "register" && data.password !== byId("confirm-password").value) {
        failure(new Error("The passwords do not match."));
        byId("confirm-password").focus();
        return;
    }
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
byId("menu-search").addEventListener("input", () => { if (menu.length) renderMenu(); });
byId("view-cart").addEventListener("click", () => {
    const heading = byId("cart-heading");
    heading.closest(".cart").scrollIntoView({ block: "start" });
    heading.focus({ preventScroll: true });
});
byId("refresh-orders").addEventListener("click", () => { notice(); refreshOrders(); });
byId("refresh-queue").addEventListener("click", () => { notice(); refreshOrders(); });
for (const group of document.querySelectorAll(".order-filters")) {
    group.addEventListener("click", (event) => {
        const control = event.target.closest("[data-order-filter]");
        if (!control) return;
        orderFilter = control.dataset.orderFilter;
        for (const filter of group.querySelectorAll("[data-order-filter]")) {
            filter.setAttribute("aria-pressed", String(filter === control));
        }
        if (orderSnapshot) renderOrders();
    });
}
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
