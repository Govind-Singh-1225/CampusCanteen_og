package edu.canteen.service;

import edu.canteen.config.Database;
import edu.canteen.dao.OrderDao;
import edu.canteen.dao.UserDao;
import edu.canteen.model.Order;
import edu.canteen.model.OrderItem;
import edu.canteen.model.OrderStatus;
import edu.canteen.model.StaffOrder;
import edu.canteen.web.ApiException;

import java.math.BigDecimal;
import java.security.SecureRandom;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

public final class OrderService {

    private static final int MAX_CART_LINES = 50;
    private static final int MAX_QUANTITY = 99;
    private static final int MAX_PIN_ATTEMPTS = 10;
    private static final BigDecimal MAX_ORDER_TOTAL = new BigDecimal("99999999.99");
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final Object PIN_GENERATION_LOCK = new Object();

    private final OrderDao orderDao = new OrderDao();
    private final UserDao userDao = new UserDao();

    public record CartItem(Long menuItemId, Integer quantity) {
    }

    public Order place(long studentId, List<CartItem> items) throws SQLException {
        Map<Long, Integer> quantities = validateCart(items);
        return inTransaction(connection -> {
            Map<Long, OrderItem> available = orderDao.readAvailableItems(connection, quantities);
            if (available.size() != quantities.size()) {
                throw new ApiException(409, "Some items are no longer available. Refresh the menu and try again.");
            }
            BigDecimal total = available.values().stream()
                    .map(OrderItem::subtotal)
                    .reduce(BigDecimal.ZERO, BigDecimal::add);
            if (total.compareTo(MAX_ORDER_TOTAL) > 0) {
                throw new ApiException(400, "The order total is too large.");
            }

            long orderId = orderDao.insert(connection, studentId, total, available);
            return requireOrder(connection, orderId, studentId);
        });
    }

    public List<Order> history(long studentId) throws SQLException {
        try (Connection connection = Database.open()) {
            return orderDao.history(connection, studentId);
        }
    }

    public Order detail(long studentId, long orderId) throws SQLException {
        try (Connection connection = Database.open()) {
            return requireOrder(connection, orderId, studentId);
        }
    }

    public List<StaffOrder> queue() throws SQLException {
        try (Connection connection = Database.open()) {
            return orderDao.queue(connection);
        }
    }

    public List<StaffOrder> allStaffOrders() throws SQLException {
        try (Connection connection = Database.open()) {
            return orderDao.allStaffOrders(connection);
        }
    }

    public StaffOrder placeStaffOrder(long staffId, String studentEmail, List<CartItem> items,
                                      OrderStatus initialStatus) throws SQLException {
        OrderStatus status = initialStatus == null ? OrderStatus.PLACED : initialStatus;
        if (status != OrderStatus.PLACED && status != OrderStatus.PREPARING) {
            throw new ApiException(400, "Counter orders must start as Placed or Preparing.");
        }
        Map<Long, Integer> quantities = validateCart(items);
        return inTransaction(connection -> {
            long customerId = staffId;
            if (studentEmail != null && !studentEmail.isBlank()) {
                String normalized = studentEmail.strip().toLowerCase(Locale.ROOT);
                customerId = userDao.findStudentByEmail(connection, normalized)
                        .orElseThrow(() -> new ApiException(404, "No student account found for " + normalized + "."))
                        .id();
            }
            Map<Long, OrderItem> available = orderDao.readAvailableItems(connection, quantities);
            if (available.size() != quantities.size()) {
                throw new ApiException(409, "Some items are no longer available. Refresh the menu and try again.");
            }
            BigDecimal total = computeTotal(available);
            long orderId = orderDao.insert(connection, customerId, status, total, available);
            return requireStaffOrder(connection, orderId);
        });
    }

    public StaffOrder staffUpdateStatus(long orderId, OrderStatus target, OrderStatus expectedStatus)
            throws SQLException {
        if (target == null) {
            throw new ApiException(400, "Choose a target order status.");
        }
        if (target == OrderStatus.DELIVERED) {
            throw new ApiException(400, "Verify the student's 4-digit pickup PIN before marking the order delivered.");
        }
        if (target == OrderStatus.READY) {
            OrderStatus expected = expectedStatus == null ? OrderStatus.PREPARING : expectedStatus;
            if (!isValidStaffTransition(expected, OrderStatus.READY)) {
                throw new ApiException(400, "Invalid order status transition.");
            }
            synchronized (PIN_GENERATION_LOCK) {
                return inTransaction(connection -> {
                    transitionToReady(connection, orderId, expected);
                    return requireStaffOrder(connection, orderId);
                });
            }
        }
        return inTransaction(connection -> {
            OrderStatus expected = expectedStatus;
            if (expected == null) {
                expected = switch (target) {
                    case PREPARING -> OrderStatus.PLACED;
                    case CANCELLED -> {
                        OrderStatus current = orderDao.lockOrderStatus(connection, orderId)
                                .orElseThrow(() -> new ApiException(404, "Order not found."));
                        if (current == OrderStatus.DELIVERED || current == OrderStatus.CANCELLED) {
                            throw new ApiException(409, "Delivered or cancelled orders cannot be cancelled.");
                        }
                        yield current;
                    }
                    default -> throw new ApiException(400, "Choose PREPARING, READY, or CANCELLED.");
                };
            } else if (!isValidStaffTransition(expected, target)) {
                throw new ApiException(400, "Invalid order status transition.");
            }
            boolean changed = orderDao.changeStatus(connection, orderId, null, expected, target);
            StaffOrder order = requireStaffOrder(connection, orderId);
            if (!changed) {
                throw new ApiException(409, "The order status has changed. Refresh and try again.");
            }
            return order;
        });
    }

    public StaffOrder verifyPickupPin(long orderId, String rawPin) throws SQLException {
        String pin = normalizePin(rawPin);
        return inTransaction(connection -> {
            if (orderDao.verifyPickupPin(connection, orderId, pin)) {
                return requireStaffOrder(connection, orderId);
            }
            OrderStatus current = orderDao.lockOrderStatus(connection, orderId)
                    .orElseThrow(() -> new ApiException(404, "Order not found."));
            if (current != OrderStatus.READY) {
                throw new ApiException(409, current == OrderStatus.DELIVERED
                        ? "Order has already been picked up and delivered."
                        : current == OrderStatus.CANCELLED
                            ? "Cancelled orders cannot be verified for pickup."
                            : "Order is not ready for pickup yet.");
            }
            throw new ApiException(400, "Incorrect pickup PIN. Check the student's 4-digit PIN and try again.");
        });
    }

    public StaffOrder updateOrderItems(long orderId, List<CartItem> items) throws SQLException {
        Map<Long, Integer> quantities = validateCart(items);
        return inTransaction(connection -> {
            OrderStatus current = orderDao.lockOrderStatus(connection, orderId)
                    .orElseThrow(() -> new ApiException(404, "Order not found."));
            if (current != OrderStatus.PLACED && current != OrderStatus.PREPARING) {
                throw new ApiException(409, "Only placed or preparing orders can be edited.");
            }
            Map<Long, OrderItem> resolved = orderDao.readEditableItems(connection, orderId, quantities);
            if (resolved.size() != quantities.size()) {
                throw new ApiException(409, "Some selected items are unavailable. Refresh the menu and try again.");
            }
            BigDecimal total = computeTotal(resolved);
            orderDao.replaceItems(connection, orderId, total, resolved);
            return requireStaffOrder(connection, orderId);
        });
    }

    public Order cancel(long studentId, long orderId) throws SQLException {
        return changeStatus(orderId, studentId, OrderStatus.PLACED, OrderStatus.CANCELLED);
    }

    public Order advance(long orderId, OrderStatus target) throws SQLException {
        if (target == null) {
            throw new ApiException(400, "Choose a target order status.");
        }
        if (target == OrderStatus.DELIVERED) {
            throw new ApiException(400, "Verify the student's 4-digit pickup PIN before marking the order delivered.");
        }
        if (target == OrderStatus.READY) {
            synchronized (PIN_GENERATION_LOCK) {
                return inTransaction(connection -> {
                    transitionToReady(connection, orderId, OrderStatus.PREPARING);
                    return requireOrder(connection, orderId, null);
                });
            }
        }
        OrderStatus expected = switch (target) {
            case PREPARING -> OrderStatus.PLACED;
            default -> throw new ApiException(400, "Choose PREPARING or READY.");
        };
        return changeStatus(orderId, null, expected, target);
    }

    private void transitionToReady(Connection connection, long orderId, OrderStatus expected)
            throws SQLException {
        OrderStatus current = orderDao.lockOrderStatus(connection, orderId)
                .orElseThrow(() -> new ApiException(404, "Order not found."));
        if (current != expected) {
            throw new ApiException(409, "The order status has changed. Refresh and try again.");
        }
        for (int attempt = 0; attempt < MAX_PIN_ATTEMPTS; attempt++) {
            String pin = generatePickupPin();
            if (orderDao.markReadyWithUniquePin(connection, orderId, expected, pin)) {
                return;
            }
        }
        throw new ApiException(503, "Could not allocate a unique pickup PIN. Please try again.");
    }

    private static String generatePickupPin() {
        return String.format(Locale.ROOT, "%04d", SECURE_RANDOM.nextInt(10_000));
    }

    private static String normalizePin(String rawPin) {
        if (rawPin == null) {
            throw new ApiException(400, "Enter a valid 4-digit pickup PIN.");
        }
        String trimmed = rawPin.strip();
        if (trimmed.length() != 4) {
            throw new ApiException(400, "Enter a valid 4-digit pickup PIN.");
        }
        for (int i = 0; i < trimmed.length(); i++) {
            char c = trimmed.charAt(i);
            if (c < '0' || c > '9') {
                throw new ApiException(400, "Enter a valid 4-digit pickup PIN.");
            }
        }
        return trimmed;
    }

    private Order changeStatus(long orderId, Long studentId, OrderStatus expected, OrderStatus target)
            throws SQLException {
        return inTransaction(connection -> {
            boolean changed = orderDao.changeStatus(connection, orderId, studentId, expected, target);
            Order order = requireOrder(connection, orderId, studentId);
            if (!changed) {
                throw new ApiException(409, "The order status has changed. Refresh and try again.");
            }
            return order;
        });
    }

    private Order requireOrder(Connection connection, long orderId, Long studentId) throws SQLException {
        return orderDao.find(connection, orderId, studentId)
                .orElseThrow(() -> new ApiException(404, "Order not found."));
    }

    private StaffOrder requireStaffOrder(Connection connection, long orderId) throws SQLException {
        return orderDao.findStaffOrder(connection, orderId)
                .orElseThrow(() -> new ApiException(404, "Order not found."));
    }

    private BigDecimal computeTotal(Map<Long, OrderItem> items) {
        BigDecimal total = items.values().stream()
                .map(OrderItem::subtotal)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        if (total.compareTo(MAX_ORDER_TOTAL) > 0) {
            throw new ApiException(400, "The order total is too large.");
        }
        return total;
    }

    private static boolean isValidStaffTransition(OrderStatus from, OrderStatus to) {
        return switch (from) {
            case PLACED -> to == OrderStatus.PREPARING || to == OrderStatus.CANCELLED;
            case PREPARING -> to == OrderStatus.READY || to == OrderStatus.CANCELLED;
            case READY -> to == OrderStatus.CANCELLED;
            case DELIVERED, CANCELLED -> false;
        };
    }

    private Map<Long, Integer> validateCart(List<CartItem> items) {
        if (items == null || items.isEmpty()) {
            throw new ApiException(400, "Add at least one item to your cart.");
        }
        if (items.size() > MAX_CART_LINES) {
            throw new ApiException(400, "A cart can contain at most 50 different menu items.");
        }

        Map<Long, Integer> quantities = new LinkedHashMap<>();
        for (CartItem item : items) {
            if (item == null || item.menuItemId() == null || item.menuItemId() <= 0
                    || item.quantity() == null || item.quantity() < 1 || item.quantity() > MAX_QUANTITY) {
                throw new ApiException(400, "Each cart item must have a valid ID and a quantity from 1 to 99.");
            }
            if (quantities.putIfAbsent(item.menuItemId(), item.quantity()) != null) {
                throw new ApiException(400, "List each menu item only once in the cart.");
            }
        }
        return quantities;
    }

    private <T> T inTransaction(TransactionWork<T> work) throws SQLException {
        try (Connection connection = Database.open()) {
            connection.setAutoCommit(false);
            try {
                T result = work.execute(connection);
                connection.commit();
                return result;
            } catch (SQLException | RuntimeException failure) {
                try {
                    connection.rollback();
                } catch (SQLException rollbackFailure) {
                    failure.addSuppressed(rollbackFailure);
                }
                throw failure;
            }
        }
    }

    @FunctionalInterface
    private interface TransactionWork<T> {
        T execute(Connection connection) throws SQLException;
    }
}
