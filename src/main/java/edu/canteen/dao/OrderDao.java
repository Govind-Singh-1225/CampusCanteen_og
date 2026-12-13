package edu.canteen.dao;

import edu.canteen.model.Order;
import edu.canteen.model.OrderItem;
import edu.canteen.model.OrderStatus;
import edu.canteen.model.StaffOrder;

import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;

public final class OrderDao {

    private static final String ORDER_QUERY = """
            SELECT o.id, o.status, o.total, o.pickup_pin, o.created_at,
                   i.menu_item_id, i.item_name, i.quantity, i.unit_price%s
            FROM orders o
            LEFT JOIN order_items i ON i.order_id = o.id
            """;

    private static final String SELECT_ORDERS = ORDER_QUERY.formatted("");
    private static final String SELECT_STAFF_ORDERS = ORDER_QUERY.formatted(", u.name AS student_name, u.role AS customer_role")
            + "JOIN users u ON u.id = o.student_id\n";

    public Map<Long, OrderItem> readAvailableItems(Connection connection, Map<Long, Integer> quantities)
            throws SQLException {
        String placeholders = String.join(", ", Collections.nCopies(quantities.size(), "?"));
        String sql = """
                SELECT id, name, price
                FROM menu_items
                WHERE available = TRUE AND id IN (%s)
                ORDER BY id
                FOR UPDATE
                """.formatted(placeholders);
        Map<Long, OrderItem> items = new LinkedHashMap<>();
        try (PreparedStatement statement = connection.prepareStatement(sql)) {
            int index = 1;
            for (long id : quantities.keySet()) {
                statement.setLong(index++, id);
            }

            try (ResultSet rows = statement.executeQuery()) {
                while (rows.next()) {
                    long id = rows.getLong("id");
                    items.put(id, new OrderItem(rows.getString("name"), quantities.get(id),
                            rows.getBigDecimal("price")));
                }
            }
        }
        return items;
    }

    public long insert(Connection connection, long studentId, BigDecimal total,
                       Map<Long, OrderItem> items) throws SQLException {
        return insert(connection, studentId, OrderStatus.PLACED, total, items);
    }

    public long insert(Connection connection, long studentId, OrderStatus status, BigDecimal total,
                       Map<Long, OrderItem> items) throws SQLException {
        long orderId;
        String insertOrder = "INSERT INTO orders (student_id, status, total) VALUES (?, ?, ?)";
        try (PreparedStatement statement = connection.prepareStatement(insertOrder, Statement.RETURN_GENERATED_KEYS)) {
            statement.setLong(1, studentId);
            statement.setString(2, status.name());
            statement.setBigDecimal(3, total);
            statement.executeUpdate();
            try (ResultSet keys = statement.getGeneratedKeys()) {
                if (!keys.next()) {
                    throw new SQLException("Database did not return an order ID");
                }
                orderId = keys.getLong(1);
            }
        }

        String insertItem = """
                INSERT INTO order_items (order_id, menu_item_id, item_name, quantity, unit_price)
                VALUES (?, ?, ?, ?, ?)
                """;
        try (PreparedStatement statement = connection.prepareStatement(insertItem)) {
            for (Map.Entry<Long, OrderItem> entry : items.entrySet()) {
                OrderItem item = entry.getValue();
                statement.setLong(1, orderId);
                statement.setLong(2, entry.getKey());
                statement.setString(3, item.name());
                statement.setInt(4, item.quantity());
                statement.setBigDecimal(5, item.unitPrice());
                statement.addBatch();
            }
            statement.executeBatch();
        }
        return orderId;
    }

    public List<Order> history(Connection connection, long studentId) throws SQLException {
        return readOrders(connection, "WHERE o.student_id = ? ORDER BY o.id DESC, i.menu_item_id", true, studentId);
    }

    public List<StaffOrder> queue(Connection connection) throws SQLException {
        String sql = SELECT_STAFF_ORDERS + """
                WHERE o.status IN ('PLACED', 'PREPARING', 'READY')
                ORDER BY o.id, i.menu_item_id
                """;
        return read(connection, sql, true).stream()
                .map(OrderRows::toStaffOrder).toList();
    }

    public List<StaffOrder> allStaffOrders(Connection connection) throws SQLException {
        String sql = SELECT_STAFF_ORDERS + """
                JOIN (SELECT id FROM orders ORDER BY id DESC LIMIT 200) recent ON recent.id = o.id
                ORDER BY o.id DESC, i.menu_item_id
                """;
        return read(connection, sql, true).stream()
                .map(OrderRows::toStaffOrder).toList();
    }

    public Optional<StaffOrder> findStaffOrder(Connection connection, long orderId) throws SQLException {
        String sql = SELECT_STAFF_ORDERS + "WHERE o.id = ? ORDER BY i.menu_item_id";
        return read(connection, sql, true, orderId).stream()
                .map(OrderRows::toStaffOrder).findFirst();
    }

    public Optional<OrderStatus> lockOrderStatus(Connection connection, long orderId) throws SQLException {
        String sql = "SELECT status FROM orders WHERE id = ? FOR UPDATE";
        try (PreparedStatement statement = connection.prepareStatement(sql)) {
            statement.setLong(1, orderId);
            try (ResultSet rows = statement.executeQuery()) {
                if (!rows.next()) {
                    return Optional.empty();
                }
                return Optional.of(OrderStatus.valueOf(rows.getString("status")));
            }
        }
    }

    public Map<Long, OrderItem> readEditableItems(Connection connection, long orderId,
                                                  Map<Long, Integer> quantities) throws SQLException {
        String placeholders = String.join(", ", Collections.nCopies(quantities.size(), "?"));
        String sql = """
                SELECT m.id, m.name, m.price
                FROM menu_items m
                LEFT JOIN order_items oi ON oi.menu_item_id = m.id AND oi.order_id = ?
                WHERE (m.available = TRUE OR oi.order_id IS NOT NULL) AND m.id IN (%s)
                ORDER BY m.id
                FOR UPDATE
                """.formatted(placeholders);
        Map<Long, OrderItem> items = new LinkedHashMap<>();
        try (PreparedStatement statement = connection.prepareStatement(sql)) {
            statement.setLong(1, orderId);
            int index = 2;
            for (long id : quantities.keySet()) {
                statement.setLong(index++, id);
            }
            try (ResultSet rows = statement.executeQuery()) {
                while (rows.next()) {
                    long id = rows.getLong("id");
                    items.put(id, new OrderItem(rows.getString("name"), quantities.get(id),
                            rows.getBigDecimal("price")));
                }
            }
        }
        return items;
    }

    public void replaceItems(Connection connection, long orderId, BigDecimal total,
                             Map<Long, OrderItem> items) throws SQLException {
        try (PreparedStatement delete = connection.prepareStatement("DELETE FROM order_items WHERE order_id = ?")) {
            delete.setLong(1, orderId);
            delete.executeUpdate();
        }
        String insertItem = """
                INSERT INTO order_items (order_id, menu_item_id, item_name, quantity, unit_price)
                VALUES (?, ?, ?, ?, ?)
                """;
        try (PreparedStatement insert = connection.prepareStatement(insertItem)) {
            for (Map.Entry<Long, OrderItem> entry : items.entrySet()) {
                OrderItem item = entry.getValue();
                insert.setLong(1, orderId);
                insert.setLong(2, entry.getKey());
                insert.setString(3, item.name());
                insert.setInt(4, item.quantity());
                insert.setBigDecimal(5, item.unitPrice());
                insert.addBatch();
            }
            insert.executeBatch();
        }
        String updateOrder = "UPDATE orders SET total = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?";
        try (PreparedStatement update = connection.prepareStatement(updateOrder)) {
            update.setBigDecimal(1, total);
            update.setLong(2, orderId);
            update.executeUpdate();
        }
    }

    public Optional<Order> find(Connection connection, long orderId, Long studentId) throws SQLException {
        if (studentId == null) {
            return readOrders(connection, "WHERE o.id = ? ORDER BY i.menu_item_id", false, orderId).stream().findFirst();
        }
        return readOrders(connection, "WHERE o.id = ? AND o.student_id = ? ORDER BY i.menu_item_id", true, orderId, studentId)
                .stream().findFirst();
    }

    public boolean markReadyWithUniquePin(Connection connection, long orderId, OrderStatus expected,
                                          String pin) throws SQLException {
        String sql = """
                UPDATE orders
                SET status = ?,
                    pickup_pin = ?,
                    pin_generated_at = CURRENT_TIMESTAMP,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
                  AND status = ?
                  AND NOT EXISTS (
                      SELECT 1 FROM orders existing
                      WHERE existing.status = 'READY'
                        AND existing.pickup_pin = ?
                        AND existing.id <> ?
                  )
                """;
        try (PreparedStatement statement = connection.prepareStatement(sql)) {
            statement.setString(1, OrderStatus.READY.name());
            statement.setString(2, pin);
            statement.setLong(3, orderId);
            statement.setString(4, expected.name());
            statement.setString(5, pin);
            statement.setLong(6, orderId);
            return statement.executeUpdate() == 1;
        }
    }

    public boolean verifyPickupPin(Connection connection, long orderId, String pin) throws SQLException {
        String sql = """
                UPDATE orders
                SET status = ?,
                    pin_verified_at = CURRENT_TIMESTAMP,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
                  AND status = ?
                  AND pickup_pin = ?
                """;
        try (PreparedStatement statement = connection.prepareStatement(sql)) {
            statement.setString(1, OrderStatus.DELIVERED.name());
            statement.setLong(2, orderId);
            statement.setString(3, OrderStatus.READY.name());
            statement.setString(4, pin);
            return statement.executeUpdate() == 1;
        }
    }

    public boolean changeStatus(Connection connection, long orderId, Long studentId, OrderStatus expected,
                                OrderStatus target) throws SQLException {
        String sql = """
                UPDATE orders
                SET status = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ? AND status = ?
                """;
        if (studentId != null) {
            sql += " AND student_id = ?";
        }
        try (PreparedStatement statement = connection.prepareStatement(sql)) {
            statement.setString(1, target.name());
            statement.setLong(2, orderId);
            statement.setString(3, expected.name());
            if (studentId != null) {
                statement.setLong(4, studentId);
            }
            return statement.executeUpdate() == 1;
        }
    }

    private List<Order> readOrders(Connection connection, String suffix, boolean includePin, long... parameters)
            throws SQLException {
        return read(connection, SELECT_ORDERS + suffix, false, parameters).stream()
                .map(row -> row.toOrder(includePin)).toList();
    }

    private Collection<OrderRows> read(Connection connection, String sql, boolean staff, long... parameters)
            throws SQLException {
        Map<Long, OrderRows> grouped = new LinkedHashMap<>();
        try (PreparedStatement statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) {
                statement.setLong(index + 1, parameters[index]);
            }

            try (ResultSet rows = statement.executeQuery()) {
                while (rows.next()) {
                    long id = rows.getLong("id");
                    OrderRows order = grouped.get(id);
                    if (order == null) {
                        order = new OrderRows(id, OrderStatus.valueOf(rows.getString("status")),
                                rows.getBigDecimal("total"), rows.getString("pickup_pin"),
                                rows.getTimestamp("created_at").toInstant().toString(),
                                new ArrayList<>(), staff ? rows.getString("student_name") : null,
                                staff && "STAFF".equals(rows.getString("customer_role")));
                        grouped.put(id, order);
                    }
                    if (rows.getObject("menu_item_id") != null) {
                        order.items().add(new OrderItem(rows.getString("item_name"), rows.getInt("quantity"),
                                rows.getBigDecimal("unit_price")));
                    }
                }
            }
        }
        return grouped.values();
    }

    private record OrderRows(long id, OrderStatus status, BigDecimal total, String pickupPin,
                             String createdAt, List<OrderItem> items, String studentName,
                             boolean counterOrder) {

        Order toOrder(boolean includePin) {
            String visiblePin = includePin && status == OrderStatus.READY ? pickupPin : null;
            return new Order(id, String.format(Locale.ROOT, "CT-%06d", id), status, total,
                    createdAt, items, visiblePin);
        }

        StaffOrder toStaffOrder() {
            boolean hasPin = status == OrderStatus.READY && pickupPin != null && !pickupPin.isBlank();
            return new StaffOrder(toOrder(false), studentName, counterOrder, hasPin);
        }
    }
}
