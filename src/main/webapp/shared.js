"use strict";

const byId = (id) => document.getElementById(id);
const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const dateTime = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" });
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

function element(tag, className, content) {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = content ?? "";
    return node;
}

function button(text, className, action) {
    const control = element("button", "button " + className, text);
    control.type = "button";
    control.addEventListener("click", action);
    return control;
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

function foodPhoto(name) {
    const tileInfo = foodPhotos.get(name);
    const photo = element("div", "food-photo");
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

async function apiRequest(path, { method = "GET", data } = {}, { getCsrf, onUnauthorized } = {}) {
    const headers = { Accept: "application/json" };
    if (data !== undefined) headers["Content-Type"] = "application/json";
    const token = getCsrf ? getCsrf() : null;
    if (method !== "GET" && token) headers["X-CSRF-Token"] = token;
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
        if (response.status === 401 && onUnauthorized) {
            onUnauthorized();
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

function groupMenuByCategory(items) {
    const groups = new Map(menuCategoryOrder.map((category) => [category, []]));
    for (const item of items) {
        const category = item.category?.trim() || "Other";
        if (!groups.has(category)) groups.set(category, []);
        groups.get(category).push(item);
    }
    return groups;
}
