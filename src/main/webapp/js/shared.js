"use strict";

const byId = (id) => document.getElementById(id);
const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const dateTime = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" });
const menuCategoryOrder = ["Breakfast", "Healthy", "Rolls", "Snacks", "Meals", "Drinks", "Desserts"];

const menuPhotoNames = [
    "Aloo Samosa", "Paneer Grilled Sandwich", "Veg Poha", "Chole Rice Bowl",
    "Paneer Paratha", "Masala Chai", "Cold Coffee", "Veg Hakka Noodles",
    "Idli Sambar", "Khaman Dhokla", "Mango Lassi", "Gulab Jamun",
    "Masala Dosa", "Aloo Paratha", "Masala Omelette Toast",
    "Veg Puff", "Steamed Veg Momos", "Masala Fries",
    "Veg Burger", "Spinach Corn Sandwich", "Rajma Rice Bowl",
    "Paneer Tikka Wrap", "Dal Tadka Rice Bowl", "Veg Biryani",
    "Lemon Iced Tea", "Fresh Lime Soda", "Sweet Lassi",
    "Chocolate Brownie", "Fruit Custard", "Rasmalai",
    "Vada Pav", "Pav Bhaji", "Medu Vada", "Upma",
    "Veg Maggi", "Chole Bhature", "Veg Fried Rice", "Paneer Butter Masala Bowl",
    "Filter Coffee", "Watermelon Juice", "Rose Falooda", "Jalebi",
    "Quinoa Sprouts Salad", "Greek Yogurt Parfait", "Oats Chia Berry Bowl",
    "Avocado Multigrain Toast", "Millet Khichdi Bowl", "Grilled Paneer Salad Bowl",
    "Peanut Butter Banana Smoothie", "Green Detox Smoothie", "Grilled Chicken Salad",
    "Boiled Egg Avocado Bowl", "Chicken Tikka Roll", "Double Egg Roll",
    "Chicken Seekh Kebab Roll", "Crispy Falafel Roll", "Veg Schezwan Roll",
    "Crispy Chicken Burger", "Steamed Chicken Momos", "Chicken Biryani",
    "Butter Chicken Rice Bowl"
];

function photoSlug(name) {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

const foodPhotos = new Map(menuPhotoNames.map((name) => [name, `assets/menu/${photoSlug(name)}.jpg`]));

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

function dietBadge(veg) {
    const isVeg = veg !== false;
    const badge = element("span", "diet-badge " + (isVeg ? "veg" : "non-veg"));
    const label = isVeg ? "Vegetarian" : "Non-Vegetarian";
    badge.title = label;
    badge.setAttribute("aria-label", label);
    return badge;
}

function foodPhoto(name) {
    const src = foodPhotos.get(name);
    const photo = element("div", "food-photo");
    photo.setAttribute("aria-hidden", "true");
    if (!src) {
        photo.classList.add("food-photo-placeholder");
        photo.textContent = "🍽";
    } else {
        const img = document.createElement("img");
        img.className = "food-photo-img";
        img.src = src;
        img.alt = "";
        img.loading = "lazy";
        img.decoding = "async";
        photo.append(img);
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
