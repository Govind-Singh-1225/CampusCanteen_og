package edu.canteen.web;

import edu.canteen.dao.MenuDao;
import edu.canteen.dao.UserDao;
import edu.canteen.model.OrderStatus;
import edu.canteen.model.User.Role;
import edu.canteen.service.OrderService;
import edu.canteen.service.OrderService.CartItem;
import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.sql.SQLException;
import java.util.List;

@WebServlet("/api/staff/*")
public final class StaffServlet extends ApiServlet {
    private final OrderService orders = new OrderService();
    private final MenuDao menu = new MenuDao();
    private final UserDao users = new UserDao();

    private record StatusChange(OrderStatus status, OrderStatus expectedStatus) {}
    private record VerifyPickupRequest(String pin) {}
    private record CounterOrderRequest(String studentEmail, List<CartItem> items, OrderStatus initialStatus) {}
    private record ItemsUpdate(List<CartItem> items) {}
    private record AvailabilityUpdate(Boolean available) {}

    @Override
    Object handle(HttpServletRequest request, HttpServletResponse response)
            throws IOException, SQLException {
        String path = request.getPathInfo();
        if ("/queue".equals(path)) {
            requireMethod(request, response, "GET");
            requireUser(request, Role.STAFF);
            return orders.queue();
        }
        if ("/orders".equals(path)) {
            if (request.getMethod().equals("GET")) {
                requireUser(request, Role.STAFF);
                return orders.allStaffOrders();
            }
            if (request.getMethod().equals("POST")) {
                var staff = requireUser(request, Role.STAFF);
                var payload = body(request, CounterOrderRequest.class);
                var created = orders.placeStaffOrder(staff.id(), payload.studentEmail(),
                        payload.items(), payload.initialStatus());
                response.setStatus(201);
                return created;
            }
            response.setHeader("Allow", "GET, POST");
            throw new ApiException(405, "Use GET or POST for this endpoint.");
        }
        if ("/menu".equals(path)) {
            requireMethod(request, response, "GET");
            requireUser(request, Role.STAFF);
            return menu.allForStaff();
        }
        if ("/students".equals(path)) {
            requireMethod(request, response, "GET");
            requireUser(request, Role.STAFF);
            return users.searchStudents(request.getParameter("q"));
        }
        if (path != null) {
            String[] parts = path.split("/", -1);
            if (parts.length == 4 && parts[1].equals("orders") && parts[3].equals("status")) {
                requireMethod(request, response, "POST");
                requireUser(request, Role.STAFF);
                var change = body(request, StatusChange.class);
                return orders.staffUpdateStatus(orderId(parts[2]), change.status(), change.expectedStatus());
            }
            if (parts.length == 4 && parts[1].equals("orders") && parts[3].equals("verify-pickup")) {
                requireMethod(request, response, "POST");
                requireUser(request, Role.STAFF);
                var verify = body(request, VerifyPickupRequest.class);
                return orders.verifyPickupPin(orderId(parts[2]), verify.pin());
            }
            if (parts.length == 4 && parts[1].equals("orders") && parts[3].equals("items")) {
                requireMethod(request, response, "POST");
                requireUser(request, Role.STAFF);
                var update = body(request, ItemsUpdate.class);
                return orders.updateOrderItems(orderId(parts[2]), update.items());
            }
            if (parts.length == 4 && parts[1].equals("menu") && parts[3].equals("availability")) {
                requireMethod(request, response, "POST");
                requireUser(request, Role.STAFF);
                var update = body(request, AvailabilityUpdate.class);
                if (update.available() == null) {
                    throw new ApiException(400, "Specify available as true or false.");
                }
                return menu.setAvailability(orderId(parts[2]), update.available())
                        .orElseThrow(ApiServlet::notFound);
            }
        }
        throw notFound();
    }
}
