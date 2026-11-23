package edu.canteen.web;

import edu.canteen.model.User.Role;
import edu.canteen.service.OrderService;
import edu.canteen.service.OrderService.CartItem;
import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.sql.SQLException;
import java.util.List;

@WebServlet("/api/orders/*")
public final class OrderServlet extends ApiServlet {
    private final OrderService orders = new OrderService();

    private record Checkout(List<CartItem> items) {}

    @Override
    Object handle(HttpServletRequest request, HttpServletResponse response)
            throws IOException, SQLException {
        String path = request.getPathInfo();
        if (path == null || path.equals("/")) {
            if (request.getMethod().equals("GET")) {
                return orders.history(requireUser(request, Role.STUDENT).id());
            }
            if (request.getMethod().equals("POST")) {
                long studentId = requireUser(request, Role.STUDENT).id();
                var order = orders.place(studentId, body(request, Checkout.class).items());
                response.setStatus(201);
                return order;
            }
            response.setHeader("Allow", "GET, POST");
            throw new ApiException(405, "Use GET or POST for this endpoint.");
        }
        String[] parts = path.split("/", -1);
        if (parts.length == 2) {
            requireMethod(request, response, "GET");
            return orders.detail(requireUser(request, Role.STUDENT).id(), orderId(parts[1]));
        }
        if (parts.length == 3 && parts[2].equals("cancel")) {
            requireMethod(request, response, "POST");
            return orders.cancel(requireUser(request, Role.STUDENT).id(), orderId(parts[1]));
        }
        throw notFound();
    }
}
