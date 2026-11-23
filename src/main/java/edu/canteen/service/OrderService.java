package edu.canteen.service;

import edu.canteen.config.Database;
import edu.canteen.dao.OrderDao;
import edu.canteen.model.Order;
import edu.canteen.model.OrderItem;
import edu.canteen.model.OrderStatus;
import edu.canteen.model.StaffOrder;
import edu.canteen.web.ApiException;

import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public final class OrderService {

    private static final int MAX_CART_LINES = 50;
    private static final int MAX_QUANTITY = 99;
    private static final BigDecimal MAX_ORDER_TOTAL = new BigDecimal("99999999.99");

    private final OrderDao orderDao = new OrderDao();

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

    public Order cancel(long studentId, long orderId) throws SQLException {
        return changeStatus(orderId, studentId, OrderStatus.PLACED, OrderStatus.CANCELLED);
    }

    public Order advance(long orderId, OrderStatus target) throws SQLException {
        if (target == null) {
            throw new ApiException(400, "Choose a target order status.");
        }
        OrderStatus expected = switch (target) {
            case PREPARING -> OrderStatus.PLACED;
            case READY -> OrderStatus.PREPARING;
            case DELIVERED -> OrderStatus.READY;
            default -> throw new ApiException(400, "Choose PREPARING, READY, or DELIVERED.");
        };
        return changeStatus(orderId, null, expected, target);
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

    private Order inTransaction(OrderWork work) throws SQLException {
        try (Connection connection = Database.open()) {
            connection.setAutoCommit(false);
            try {
                Order order = work.execute(connection);
                connection.commit();
                return order;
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
    private interface OrderWork {
        Order execute(Connection connection) throws SQLException;
    }
}
