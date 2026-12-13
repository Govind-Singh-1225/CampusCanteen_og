"use strict";

const cart = new Map();
const canteenPicks = ["Masala Dosa", "Paneer Tikka Wrap", "Chicken Tikka Roll", "Quinoa Sprouts Salad", "Mango Lassi"];
let user = null;
let csrfToken = null;
let menu = [];
let activeMenuCategory = "";
let dietFilter = "ALL";
let orders = [];
let orderSnapshot = "";
let orderFilter = "ALL";
let updating = false;
let requestVersion = 0;
let queueRequest = null;
let loginRole = new URLSearchParams(window.location.search).get("role") === "staff" ? "STAFF" : "STUDENT";

function request(path, options) {
    const owner = user;
    return apiRequest(path, options, {
        getCsrf: () => csrfToken,
        onUnauthorized: owner ? () => {
            if (owner === user) showSession(null);
        } : null
    });
}

function menuCard(item) {
    const card = element("article", "panel menu-card");
    card.id = "dish-" + item.id;
    const content = element("div", "menu-card-content");
    const titleRow = element("div", "dish-title-row");
    titleRow.append(dietBadge(item.veg), element("h4", "", item.name));
    const action = element("div", "menu-action");
    const add = button("+ Add", "primary", () => changeQuantity(item.id, 1));
    add.setAttribute("aria-label", "Add " + item.name + " to cart");
    add.dataset.focusKey = "add:" + item.id;
    action.append(element("strong", "price", money.format(item.price)), add);
    content.append(titleRow);
    if (item.description) content.append(element("p", "dish-description", item.description));
    content.append(action);
    card.append(foodPhoto(item.name), content);
    return card;
}

function renderFeaturedDishes(visible, sourceMenu = menu) {
    const feature = byId("featured-menu");
    feature.hidden = !visible;
    if (!visible) return;
    const selected = canteenPicks.map((name) => sourceMenu.find((item) => item.name === name)).filter(Boolean);
    const alternatives = sourceMenu.filter((item) => !selected.includes(item) && foodPhotos.has(item.name));
    const featured = [...selected, ...alternatives].slice(0, 3);
    feature.hidden = !featured.length;
    byId("featured-items").replaceChildren(...featured.map((item) => {
        const link = element("a", "featured-link");
        link.href = "#dish-" + item.id;
        const label = element("span", "featured-label");
        const nameLine = element("span", "featured-name-row");
        nameLine.append(dietBadge(item.veg), element("strong", "", item.name));
        label.append(nameLine, element("span", "featured-price", money.format(item.price)));
        link.append(foodPhoto(item.name), label);
        link.addEventListener("click", (event) => {
            event.preventDefault();
            const dish = byId("dish-" + item.id);
            if (!dish) return;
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
    for (const option of byId("diet-toggle").querySelectorAll("[data-diet-filter]")) {
        option.setAttribute("aria-pressed", String(option.dataset.dietFilter === dietFilter));
    }
    list.replaceChildren();
    navigation.replaceChildren();
    navigation.hidden = !menu.length;
    count.hidden = !menu.length;
    if (!menu.length) {
        renderFeaturedDishes(false);
        list.append(element("p", "panel menu-state empty", "No dishes are available right now. Check back soon."));
        return;
    }

    const dietaryMenu = menu.filter((item) =>
        dietFilter === "ALL" || (dietFilter === "VEG" ? item.veg !== false : item.veg === false));
    const groups = groupMenuByCategory(dietaryMenu);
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
    renderFeaturedDishes(!activeMenuCategory && !search, dietaryMenu);
    if (!shown) {
        const empty = element("div", "panel menu-state empty");
        const reset = button("Clear filters", "outline", () => {
            byId("menu-search").value = "";
            activeMenuCategory = "";
            dietFilter = "ALL";
            renderMenu();
            byId("menu-search").focus();
        });
        empty.append(element("h3", "", "No matching dishes"),
            element("p", "", "Try another search, dietary toggle, or category."), reset);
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
    const navBadge = byId("nav-cart-badge");
    navBadge.textContent = units;
    navBadge.hidden = units === 0;
    byId("cart-nav").setAttribute("aria-label", units ? `View cart (${itemCount})` : "View cart");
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

function orderCard(order) {
    const state = statuses[order.status] || { label: order.status };
    const card = element("article", "panel order-card" + (state.next ? " active-order" : ""));
    const header = element("div", "order-card-heading");
    const summary = element("div", "order-card-title");
    const date = new Date(order.createdAt);
    summary.append(element("h3", "token", order.token));
    if (!Number.isNaN(date.getTime())) {
        const time = element("time", "order-date", dateTime.format(date));
        time.dateTime = date.toISOString();
        summary.append(time);
    }
    header.append(summary, element("span", "status " + order.status.toLowerCase(), state.label));
    card.append(header);

    if (order.status !== "CANCELLED") card.append(orderProgress(order.status));

    if (order.status === "READY" && order.pickupPin) {
        const pickupCard = element("section", "pickup-handoff-card");
        pickupCard.setAttribute("aria-label", "Counter pickup verification");

        const pinBlock = element("div", "pickup-pin-block");
        const spacedPin = String(order.pickupPin).split("").join(" ");
        const pinValue = element("strong", "pickup-pin-code", spacedPin);
        pinValue.setAttribute("aria-label", "Pickup PIN " + spacedPin);
        pinBlock.append(
            element("span", "pickup-pin-label", "Pickup PIN"),
            pinValue,
            element("p", "pickup-pin-hint", "Show this at the counter to collect your order")
        );

        const qrWrap = element("div", "pickup-qr-wrap");
        const qrBox = element("div", "pickup-qr-box");
        qrBox.setAttribute("aria-label", `QR code for order ${order.token}`);
        if (typeof QRCode === "function") {
            new QRCode(qrBox, {
                text: JSON.stringify({ orderId: order.id, pin: order.pickupPin }),
                width: 124,
                height: 124,
                colorDark: "#242424",
                colorLight: "#ffffff",
                correctLevel: QRCode.CorrectLevel.M
            });
        } else {
            qrBox.textContent = "QR unavailable offline";
            qrBox.classList.add("pickup-qr-fallback");
        }
        qrWrap.append(qrBox);

        pickupCard.append(pinBlock, qrWrap);
        card.append(pickupCard);
    }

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
    if (order.status === "PLACED") {
        const action = button("Cancel order", "outline", () => cancelOrder(order));
        action.dataset.orderAction = order.id;
        action.setAttribute("aria-label", action.textContent + " " + order.token);
        action.disabled = updating;
        footer.append(action);
    } else if (order.status === "READY" && !order.pickupPin) {
        footer.append(element("span", "pickup-note", "Show this token at the counter"));
    }
    card.append(footer);
    return card;
}

function renderOrders() {
    const list = byId("student-orders");
    const focused = list.contains(document.activeElement) ? document.activeElement.dataset.orderAction : null;
    const filters = byId("student-order-filters");
    for (const control of filters.querySelectorAll("[data-order-filter]")) {
        control.setAttribute("aria-pressed", String(control.dataset.orderFilter === orderFilter));
    }
    const visible = orders.filter((order) => orderFilter === "ALL"
        || (orderFilter === "ACTIVE" ? Boolean(statuses[order.status]?.next) : order.status === orderFilter));
    visible.sort((first, second) => Number(Boolean(statuses[second.status]?.next))
        - Number(Boolean(statuses[first.status]?.next)));
    list.replaceChildren(...visible.map((order) => orderCard(order)));
    if (!visible.length) {
        const empty = element("div", "order-empty panel");
        const heading = orders.length ? "No orders match this filter." : "No orders yet.";
        empty.append(element("h3", "", heading));
        if (!orders.length) {
            empty.append(button("Browse menu", "primary", () => byId("menu-nav").click()));
        }
        list.append(empty);
    }
    if (focused) {
        const action = [...list.querySelectorAll("[data-order-action]")].find((node) => node.dataset.orderAction === focused);
        (action || byId("orders-heading")).focus();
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
    const refresh = byId("refresh-orders");
    const list = byId("student-orders");
    const pending = request("orders");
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

async function cancelOrder(order) {
    if (updating) return;
    updating = true;
    requestVersion++;
    notice();
    const list = byId("student-orders");
    for (const control of list.querySelectorAll("button")) control.disabled = true;
    try {
        const changed = await request("orders/" + order.id + "/cancel", { method: "POST" });
        const next = orders.map((previous) => previous.id === changed.id ? { ...previous, ...changed } : previous);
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

function updateAuthCopy(registering) {
    const staffMode = loginRole === "STAFF";
    byId("auth-heading").textContent = registering
        ? "Create student account"
        : staffMode ? "Canteen staff sign in" : "Sign in";
    byId("auth-description").textContent = registering
        ? "Set up your account to order from the campus menu."
        : staffMode
            ? "Sign in with your staff account to take counter orders and manage the queue."
            : "Sign in to order ahead from the campus menu.";
    byId("auth-toggle").hidden = staffMode;
    byId("staff-login-note").hidden = !staffMode || registering;
}

function setLoginRole(role, focus = false) {
    loginRole = role === "STAFF" ? "STAFF" : "STUDENT";
    for (const option of byId("login-role-toggle").querySelectorAll("[data-login-role]")) {
        option.setAttribute("aria-pressed", String(option.dataset.loginRole === loginRole));
    }
    if (loginRole === "STAFF") {
        toggleAuth(false, false);
    } else {
        updateAuthCopy(!byId("register-form").hidden);
    }
    if (focus) byId("sign-in-form").querySelector("input").focus();
}

function toggleAuth(registering, focus = false) {
    if (registering && loginRole === "STAFF") {
        loginRole = "STUDENT";
        for (const option of byId("login-role-toggle").querySelectorAll("[data-login-role]")) {
            option.setAttribute("aria-pressed", String(option.dataset.loginRole === "STUDENT"));
        }
    }
    byId("sign-in-form").hidden = registering;
    byId("register-form").hidden = !registering;
    byId("login-role-toggle").hidden = registering;
    byId("auth-toggle").textContent = registering ? "Back to sign in" : "Create a student account";
    updateAuthCopy(registering);
    for (const control of document.querySelectorAll(".password-toggle")) setPasswordVisibility(control, false);
    if (focus) byId(registering ? "register-form" : "sign-in-form").querySelector("input").focus();
}

function showSession(session) {
    user = session?.user || null;
    csrfToken = session?.csrfToken || null;
    if (user?.role === "STAFF") {
        window.location.replace("staff.html");
        return;
    }
    orders = [];
    menu = [];
    activeMenuCategory = "";
    dietFilter = "ALL";
    byId("menu-search").value = "";
    orderSnapshot = "";
    orderFilter = "ALL";
    byId("student-orders").replaceChildren();
    byId("student-orders").removeAttribute("aria-busy");
    queueRequest = null;
    cart.clear();
    byId("account").hidden = !user;
    byId("student-nav").hidden = !user;
    byId("account-name").textContent = user?.name || "";
    byId("account-initial").textContent = user?.name?.trim().slice(0, 1).toUpperCase() || "";
    byId("auth").hidden = Boolean(user);
    byId("student").hidden = !user;
    setLoginRole(loginRole, false);
    if (user) {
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
    if (operation === "login") {
        data.rememberMe = byId("remember-browser").checked;
        data.role = loginRole;
    }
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
        if (user && user.role !== "STAFF") byId("sign-out").focus();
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

byId("login-role-toggle").addEventListener("click", (event) => {
    const control = event.target.closest("[data-login-role]");
    if (!control) return;
    notice();
    setLoginRole(control.dataset.loginRole, true);
});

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
byId("cart-nav").addEventListener("click", () => {
    switchStudentView(false);
    const cartAside = byId("cart-heading").closest(".cart");
    cartAside.scrollIntoView({ behavior: "smooth", block: "start" });
    byId("cart-heading").focus({ preventScroll: true });
    cartAside.classList.remove("cart-highlight");
    void cartAside.offsetWidth;
    cartAside.classList.add("cart-highlight");
    setTimeout(() => cartAside.classList.remove("cart-highlight"), 950);
});
byId("diet-toggle").addEventListener("click", (event) => {
    const control = event.target.closest("[data-diet-filter]");
    if (!control) return;
    const next = control.dataset.dietFilter;
    dietFilter = (next !== "ALL" && dietFilter === next) ? "ALL" : next;
    if (menu.length) renderMenu();
});
byId("refresh-menu").addEventListener("click", () => { notice(); loadMenu(); });
byId("menu-search").addEventListener("input", () => { if (menu.length) renderMenu(); });
byId("view-cart").addEventListener("click", () => {
    const heading = byId("cart-heading");
    heading.closest(".cart").scrollIntoView({ block: "start" });
    heading.focus({ preventScroll: true });
});
byId("refresh-orders").addEventListener("click", () => { notice(); refreshOrders(); });
byId("student-order-filters").addEventListener("click", (event) => {
    const control = event.target.closest("[data-order-filter]");
    if (!control) return;
    orderFilter = control.dataset.orderFilter;
    for (const filter of byId("student-order-filters").querySelectorAll("[data-order-filter]")) {
        filter.setAttribute("aria-pressed", String(filter === control));
    }
    if (orderSnapshot) renderOrders();
});
byId("place-order").addEventListener("click", placeOrder);

notice("Connecting to UniDine…");
request("auth/session").then((session) => {
    notice();
    showSession(session);
}).catch((error) => {
    showSession(null);
    failure(error);
});

setInterval(() => {
    if (document.visibilityState === "visible" && user && user.role !== "STAFF"
        && !byId("orders-view").hidden) refreshOrders();
}, 5000);
