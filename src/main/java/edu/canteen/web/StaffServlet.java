package edu.canteen.web;

import edu.canteen.model.OrderStatus;
import edu.canteen.model.User.Role;
import edu.canteen.service.OrderService;
import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.sql.SQLException;

@WebServlet("/api/staff/*")
public final class StaffServlet extends ApiServlet {
    private final OrderService orders = new OrderService();

    private record StatusChange(OrderStatus status) {}

    @Override
    Object handle(HttpServletRequest request, HttpServletResponse response)
            throws IOException, SQLException {
        String path = request.getPathInfo();
        if ("/queue".equals(path)) {
            requireMethod(request, response, "GET");
            requireUser(request, Role.STAFF);
            return orders.queue();
        }
        if (path != null) {
            String[] parts = path.split("/", -1);
            if (parts.length == 4 && parts[1].equals("orders") && parts[3].equals("status")) {
                requireMethod(request, response, "POST");
                requireUser(request, Role.STAFF);
                return orders.advance(orderId(parts[2]), body(request, StatusChange.class).status());
            }
        }
        throw notFound();
    }
}
