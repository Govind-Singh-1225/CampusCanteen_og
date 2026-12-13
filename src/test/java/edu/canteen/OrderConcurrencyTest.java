package edu.canteen;

import edu.canteen.config.Database;
import edu.canteen.model.Order;
import edu.canteen.model.OrderStatus;
import edu.canteen.model.StaffOrder;
import edu.canteen.model.User;
import edu.canteen.service.AuthService;
import edu.canteen.service.OrderService;
import edu.canteen.service.OrderService.CartItem;
import edu.canteen.web.ApiException;

import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

public final class OrderConcurrencyTest {

    private OrderConcurrencyTest() {
    }

    public static void main(String[] args) throws Exception {
        MenuFixture menu = readSeededMenuItem();
        String unique = UUID.randomUUID().toString();
        User student = new AuthService().register("Concurrency Test", unique + "@test.invalid", unique);
        OrderService orders = new OrderService();
        List<CartItem> cart = List.of(new CartItem(menu.id(), 2));

        try {
            List<Order> placed = race(
                    () -> orders.place(student.id(), cart),
                    () -> orders.place(student.id(), cart));
            Order first = placed.getFirst();
            Order second = placed.getLast();
            require(first.id() != second.id() && !first.token().equals(second.token()),
                    "Simultaneous checkouts returned duplicate order IDs or tokens.");
            BigDecimal expected = menu.price().multiply(BigDecimal.valueOf(2));
            for (Order order : placed) {
                require(order.total().compareTo(expected) == 0 && order.items().size() == 1
                                && order.items().getFirst().quantity() == 2,
                        "Checkout did not persist the full cart at the database price.");
            }

            List<Boolean> results = race(
                    () -> tryStatusChange(() -> orders.cancel(student.id(), first.id())),
                    () -> tryStatusChange(() -> orders.advance(first.id(), OrderStatus.PREPARING)));
            require(results.getFirst() != results.getLast(),
                    "Exactly one of cancellation and preparation must succeed.");
            OrderStatus winningStatus = results.getFirst() ? OrderStatus.CANCELLED : OrderStatus.PREPARING;
            require(orders.detail(student.id(), first.id()).status() == winningStatus,
                    "The stored status does not match the winning update.");
            require(orders.history(student.id()).size() == 2, "Both orders must appear in student history.");

            verifyPickupPinFlow(orders, student.id(), second.id());

            System.out.printf("Distinct tokens: %s and %s%n", first.token(), second.token());
            System.out.printf("Exactly one status change succeeded: %s%n", winningStatus);
        } finally {
            deleteTestRows(student.id());
        }
    }

    private static void verifyPickupPinFlow(OrderService orders, long studentId, long orderId) throws Exception {
        require(orders.detail(studentId, orderId).pickupPin() == null,
                "Placed orders must not expose a pickup PIN.");

        orders.staffUpdateStatus(orderId, OrderStatus.PREPARING, OrderStatus.PLACED);
        requireApiStatus(() -> orders.verifyPickupPin(orderId, "0000"), 409,
                "Verifying a PREPARING order must fail with 409.");

        StaffOrder readyStaffOrder = orders.staffUpdateStatus(orderId, OrderStatus.READY, OrderStatus.PREPARING);
        require(readyStaffOrder.status() == OrderStatus.READY && readyStaffOrder.hasPickupPin(),
                "Transitioning to READY must mark hasPickupPin on the staff view.");

        Order readyStudentOrder = orders.detail(studentId, orderId);
        String pin = readyStudentOrder.pickupPin();
        require(pin != null && pin.matches("\\d{4}"),
                "Transitioning to READY must generate a 4-digit numeric pickup PIN.");

        requireApiStatus(() -> orders.staffUpdateStatus(orderId, OrderStatus.DELIVERED, OrderStatus.READY), 400,
                "Direct READY -> DELIVERED status update without PIN verification must be blocked.");
        require(orders.detail(studentId, orderId).status() == OrderStatus.READY,
                "Blocked direct transition must not change order status.");

        requireApiStatus(() -> orders.verifyPickupPin(999_999_999L, pin), 404,
                "Verifying a missing order must fail with 404.");
        requireApiStatus(() -> orders.verifyPickupPin(orderId, "12"), 400,
                "Malformed pickup PIN must fail with 400.");

        String wrongPin = "0000".equals(pin) ? "0001" : "0000";
        requireApiStatus(() -> orders.verifyPickupPin(orderId, wrongPin), 400,
                "Submitting a wrong pickup PIN must fail with 400.");
        require(orders.detail(studentId, orderId).status() == OrderStatus.READY,
                "Wrong pickup PIN must leave order in READY status.");

        List<Boolean> verifyRace = race(
                () -> tryStatusChange(() -> orders.verifyPickupPin(orderId, pin)),
                () -> tryStatusChange(() -> orders.verifyPickupPin(orderId, pin)));
        require(verifyRace.getFirst() != verifyRace.getLast(),
                "Concurrent verification with the correct PIN must succeed exactly once.");

        Order delivered = orders.detail(studentId, orderId);
        require(delivered.status() == OrderStatus.DELIVERED,
                "Winning PIN verification must transition the order to DELIVERED.");
        require(delivered.pickupPin() == null,
                "Completed orders must hide the pickup PIN from student responses.");
        requireApiStatus(() -> orders.verifyPickupPin(orderId, pin), 409,
                "Re-verifying an already delivered order must fail with 409.");

        System.out.printf("Verified pickup PIN handoff for order %s%n", delivered.token());
    }

    private static <T> List<T> race(Callable<T> first, Callable<T> second) throws Exception {
        CyclicBarrier start = new CyclicBarrier(2);
        try (ExecutorService executor = Executors.newFixedThreadPool(2)) {
            Future<T> left = executor.submit(() -> {
                start.await(10, TimeUnit.SECONDS);
                return first.call();
            });
            Future<T> right = executor.submit(() -> {
                start.await(10, TimeUnit.SECONDS);
                return second.call();
            });
            return List.of(left.get(20, TimeUnit.SECONDS), right.get(20, TimeUnit.SECONDS));
        }
    }

    private static boolean tryStatusChange(Callable<?> change) throws Exception {
        try {
            change.call();
            return true;
        } catch (ApiException exception) {
            if (exception.status() == 409) {
                return false;
            }
            throw exception;
        }
    }

    private static void requireApiStatus(Callable<?> action, int expectedStatus, String message) throws Exception {
        try {
            action.call();
            throw new AssertionError(message + " (succeeded unexpectedly)");
        } catch (ApiException exception) {
            if (exception.status() != expectedStatus) {
                throw new AssertionError(message + " (expected HTTP " + expectedStatus
                        + " but got " + exception.status() + ": " + exception.getMessage() + ")");
            }
        }
    }

    private static MenuFixture readSeededMenuItem() throws SQLException {
        String sql = "SELECT id, price FROM menu_items WHERE available = TRUE ORDER BY id LIMIT 1";
        try (Connection connection = Database.open();
             PreparedStatement statement = connection.prepareStatement(sql);
             ResultSet rows = statement.executeQuery()) {
            require(rows.next(), "Seed the test database with at least one available menu item.");
            return new MenuFixture(rows.getLong("id"), rows.getBigDecimal("price"));
        }
    }

    private static void deleteTestRows(long studentId) throws SQLException {
        List<String> statements = List.of(
                "DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE student_id = ?)",
                "DELETE FROM orders WHERE student_id = ?",
                "DELETE FROM users WHERE id = ?");
        try (Connection connection = Database.open()) {
            for (String sql : statements) {
                try (PreparedStatement statement = connection.prepareStatement(sql)) {
                    statement.setLong(1, studentId);
                    statement.executeUpdate();
                }
            }
        }
    }

    private static void require(boolean passed, String message) {
        if (!passed) {
            throw new AssertionError(message);
        }
    }

    private record MenuFixture(long id, BigDecimal price) {
    }
}
