<%@ page contentType="text/html;charset=UTF-8" session="false" trimDirectiveWhitespaces="true" %>
<%@ page import="jakarta.servlet.RequestDispatcher" %>
<%
    boolean missing = Integer.valueOf(404).equals(request.getAttribute(RequestDispatcher.ERROR_STATUS_CODE));
    String home = request.getContextPath() + "/";
    String code = missing ? "404" : "500";
    response.setHeader("Cache-Control", "no-store");
%>
<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="theme-color" content="#FFF9F3">
    <title><%= missing ? "Page not found" : "Server error" %> | Campus Canteen</title>
    <link rel="stylesheet" href="<%= home %>error.css">
    <script src="<%= home %>error.js" defer></script>
</head>
<body>
    <main class="error-layout">
        <div class="place-setting" aria-hidden="true">
            <span class="fork"></span>
            <span class="plate"><%= code %></span>
            <span class="knife"></span>
        </div>
        <div class="error-content">
            <h1><%= missing ? "Oops! This page is off the menu." : "Something went wrong in the kitchen." %></h1>
            <p><%= missing
                    ? "The page you're looking for doesn't exist or may have moved."
                    : "Campus Canteen couldn't load this page. Please try again in a moment." %></p>
            <div class="error-actions">
                <a class="error-action primary-action" href="<%= home %>">Back to home</a>
                <a class="error-action" href="<%= home %>" id="go-back">Go back</a>
            </div>
        </div>
    </main>
</body>
</html>
