package edu.canteen.web;

import edu.canteen.config.Database;
import edu.canteen.model.User;
import edu.canteen.model.User.Role;
import edu.canteen.service.AuthService;
import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.sql.SQLException;
import java.util.Map;

@WebServlet("/api/auth/*")
public final class AuthServlet extends ApiServlet {
    private final AuthService auth = new AuthService();

    private record Registration(String name, String email, String password) {}
    private record Login(String email, String password, boolean rememberMe, Role role) {}

    @Override
    Object handle(HttpServletRequest request, HttpServletResponse response)
            throws IOException, SQLException {
        String path = request.getPathInfo();
        if (path == null) {
            throw notFound();
        }
        return switch (path) {
            case "/health" -> {
                requireMethod(request, response, "GET");
                try (var connection = Database.open();
                     var query = connection.prepareStatement("SELECT 1 FROM users LIMIT 1")) {
                    query.setQueryTimeout(3);
                    try (var result = query.executeQuery()) {
                        yield Map.of("database", "ok");
                    }
                }
            }
            case "/session" -> {
                requireMethod(request, response, "GET");
                yield sessionView(request);
            }
            case "/register" -> {
                requireMethod(request, response, "POST");
                var details = body(request, Registration.class);
                var view = signIn(request, auth.register(details.name(), details.email(), details.password()));
                response.setStatus(201);
                yield view;
            }
            case "/login" -> {
                requireMethod(request, response, "POST");
                var details = body(request, Login.class);
                User authenticated = auth.login(details.email(), details.password());
                if (details.role() != null && authenticated.role() != details.role()) {
                    throw new ApiException(403, details.role() == Role.STAFF
                            ? "This account is a User account. Switch the toggle to User to sign in."
                            : "This is a Canteen Staff account. Switch the toggle to Canteen staff to sign in.");
                }
                var view = signIn(request, authenticated);
                if (details.rememberMe()) {
                    rememberBrowser(request, response);
                }
                yield view;
            }
            case "/logout" -> {
                requireMethod(request, response, "POST");
                requireUser(request, null);
                var session = request.getSession(false);
                if (session != null) {
                    session.invalidate();
                }
                setSessionCookie(request, response, "", 0);
                yield new SessionView(null, null);
            }
            default -> throw notFound();
        };
    }
}
