"use strict";

document.getElementById("go-back").addEventListener("click", (event) => {
    const home = event.currentTarget.href;
    if (document.referrer.startsWith(home) && window.history.length > 1) {
        event.preventDefault();
        window.history.back();
    }
});
