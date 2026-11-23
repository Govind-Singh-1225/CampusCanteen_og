package edu.canteen.web;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonParseException;
import com.google.gson.Strictness;
import edu.canteen.model.User;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.SQLException;
import java.util.UUID;

abstract class ApiServlet extends HttpServlet {
    private static final Gson JSON = new GsonBuilder().serializeNulls()
            .setStrictness(Strictness.STRICT).create();
    private static final int MAX_BODY_BYTES = 16_384;
    private static final int REMEMBER_SECONDS = 7 * 24 * 60 * 60;

    record SessionView(User user, String csrfToken) {}
    private record ErrorBody(String error) {}

    @Override
    protected final void service(HttpServletRequest request, HttpServletResponse response)
            throws IOException {
        response.setContentType("application/json;charset=UTF-8");
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("X-Content-Type-Options", "nosniff");
        Object result;
        try {
            result = handle(request, response);
        } catch (ApiException e) {
            response.setStatus(e.status());
            result = new ErrorBody(e.getMessage());
        } catch (JsonParseException e) {
            response.setStatus(400);
            result = new ErrorBody("Invalid JSON request.");
        } catch (SQLException e) {
            getServletContext().log("Canteen database operation failed.", e);
            response.setStatus(503);
            result = new ErrorBody("The database is unavailable. Try again shortly.");
        }
        JSON.toJson(result, response.getWriter());
    }

    abstract Object handle(HttpServletRequest request, HttpServletResponse response)
            throws IOException, SQLException;

    static <T> T body(HttpServletRequest request, Class<T> type) throws IOException {
        String contentType = request.getContentType();
        if (contentType == null || !contentType.split(";", 2)[0].strip()
                .equalsIgnoreCase("application/json")) {
            throw new ApiException(415, "Send the request as application/json.");
        }
        byte[] bytes = request.getInputStream().readNBytes(MAX_BODY_BYTES + 1);
        if (bytes.length > MAX_BODY_BYTES) {
            throw new ApiException(413, "The request is too large.");
        }
        T payload = JSON.fromJson(new String(bytes, StandardCharsets.UTF_8), type);
        if (payload == null) {
            throw new ApiException(400, "A JSON request body is required.");
        }
        return payload;
    }

    static SessionView sessionView(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null) {
            return new SessionView(null, null);
        }
        try {
            if (Boolean.TRUE.equals(session.getAttribute("rememberBrowser"))
                    && System.currentTimeMillis() - session.getCreationTime() >= REMEMBER_SECONDS * 1_000L) {
                session.invalidate();
                return new SessionView(null, null);
            }
            return session.getAttribute("canteenSession") instanceof SessionView view
                    ? view : new SessionView(null, null);
        } catch (IllegalStateException e) {
            // A concurrent logout can invalidate the session during a poll.
            return new SessionView(null, null);
        }
    }

    static SessionView signIn(HttpServletRequest request, User user) {
        HttpSession session = request.getSession(false);
        if (session != null) {
            session.invalidate();
        }
        var view = new SessionView(user, UUID.randomUUID().toString());
        request.getSession(true).setAttribute("canteenSession", view);
        return view;
    }

    static void rememberBrowser(HttpServletRequest request, HttpServletResponse response) {
        HttpSession session = request.getSession(false);
        session.setAttribute("rememberBrowser", true);
        session.setMaxInactiveInterval(REMEMBER_SECONDS);
        setSessionCookie(request, response, session.getId(), REMEMBER_SECONDS);
    }

    static void setSessionCookie(HttpServletRequest request, HttpServletResponse response, String value, int maxAge) {
        var config = request.getServletContext().getSessionCookieConfig();
        String name = config.getName() == null ? "JSESSIONID" : config.getName();
        String path = config.getPath() == null ? request.getContextPath() : config.getPath();
        // Replace the container's session-only cookie using the same name and scope.
        response.setHeader("Set-Cookie", name + "=" + value
                + "; Path=" + (path.isEmpty() ? "/" : path) + "; Max-Age=" + maxAge
                + "; HttpOnly; SameSite=Lax" + (request.isSecure() || config.isSecure() ? "; Secure" : ""));
    }

    static User requireUser(HttpServletRequest request, User.Role role) {
        SessionView view = sessionView(request);
        if (view.user() == null) {
            throw new ApiException(401, "Sign in to continue.");
        }
        if (role != null && view.user().role() != role) {
            throw new ApiException(403, "Your account cannot perform this action.");
        }
        if (!request.getMethod().equals("GET")) {
            String token = request.getHeader("X-CSRF-Token");
            if (token == null || !MessageDigest.isEqual(
                    view.csrfToken().getBytes(StandardCharsets.UTF_8),
                    token.getBytes(StandardCharsets.UTF_8))) {
                throw new ApiException(403, "Your session changed. Refresh and try again.");
            }
        }
        return view.user();
    }

    static void requireMethod(HttpServletRequest request, HttpServletResponse response, String method) {
        if (!request.getMethod().equals(method)) {
            response.setHeader("Allow", method);
            throw new ApiException(405, "Use " + method + " for this endpoint.");
        }
    }

    static long orderId(String value) {
        try {
            long id = Long.parseLong(value);
            if (id > 0) {
                return id;
            }
        } catch (NumberFormatException ignored) {
            // Invalid path IDs share the same response as missing orders.
        }
        throw notFound();
    }

    static ApiException notFound() {
        return new ApiException(404, "The requested resource was not found.");
    }
}
