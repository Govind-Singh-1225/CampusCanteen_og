package edu.canteen.config;

import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Creates the database schema and seeds default menu items via pure Java JDBC.
 */
public final class DatabaseInitializer {
    private record SeedMenuItem(long id, String name, String category, BigDecimal price, boolean veg) {}

    private static final List<String> SCHEMA_STATEMENTS = List.of(
            """
            CREATE TABLE IF NOT EXISTS users (
                id BIGINT AUTO_INCREMENT PRIMARY KEY,
                name VARCHAR(100) NOT NULL,
                email VARCHAR(254) NOT NULL UNIQUE,
                password_hash VARCHAR(255) NOT NULL,
                role VARCHAR(20) NOT NULL CHECK (role IN ('STUDENT', 'STAFF'))
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS menu_items (
                id BIGINT AUTO_INCREMENT PRIMARY KEY,
                name VARCHAR(100) NOT NULL,
                category VARCHAR(60) NOT NULL,
                price DECIMAL(10,2) NOT NULL CHECK (price >= 0),
                available BOOLEAN NOT NULL DEFAULT TRUE,
                veg BOOLEAN NOT NULL DEFAULT TRUE
            )
            """,
            "ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS veg BOOLEAN NOT NULL DEFAULT TRUE",
            """
            CREATE TABLE IF NOT EXISTS orders (
                id BIGINT AUTO_INCREMENT PRIMARY KEY,
                student_id BIGINT NOT NULL,
                status VARCHAR(20) NOT NULL CHECK (status IN ('PLACED', 'PREPARING', 'READY', 'DELIVERED', 'CANCELLED')),
                total DECIMAL(10,2) NOT NULL CHECK (total >= 0),
                pickup_pin VARCHAR(4),
                pin_generated_at TIMESTAMP,
                pin_verified_at TIMESTAMP,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (student_id) REFERENCES users(id)
            )
            """,
            "ALTER TABLE orders ADD COLUMN IF NOT EXISTS pickup_pin VARCHAR(4)",
            "ALTER TABLE orders ADD COLUMN IF NOT EXISTS pin_generated_at TIMESTAMP",
            "ALTER TABLE orders ADD COLUMN IF NOT EXISTS pin_verified_at TIMESTAMP",
            "CREATE INDEX IF NOT EXISTS idx_orders_student_history ON orders (student_id, id)",
            "CREATE INDEX IF NOT EXISTS idx_orders_active_queue ON orders (status, id)",
            """
            CREATE TABLE IF NOT EXISTS order_items (
                order_id BIGINT NOT NULL,
                menu_item_id BIGINT NOT NULL,
                item_name VARCHAR(100) NOT NULL,
                quantity INT NOT NULL CHECK (quantity BETWEEN 1 AND 99),
                unit_price DECIMAL(10,2) NOT NULL CHECK (unit_price >= 0),
                PRIMARY KEY (order_id, menu_item_id),
                FOREIGN KEY (order_id) REFERENCES orders(id),
                FOREIGN KEY (menu_item_id) REFERENCES menu_items(id)
            )
            """
    );

    private static final List<SeedMenuItem> DEFAULT_MENU = List.of(
            item(1, "Aloo Samosa", "Snacks", "20.00", true),
            item(2, "Paneer Grilled Sandwich", "Snacks", "65.00", true),
            item(3, "Veg Poha", "Breakfast", "35.00", true),
            item(4, "Chole Rice Bowl", "Meals", "75.00", true),
            item(5, "Paneer Paratha", "Meals", "60.00", true),
            item(6, "Masala Chai", "Drinks", "15.00", true),
            item(7, "Cold Coffee", "Drinks", "55.00", true),
            item(8, "Veg Hakka Noodles", "Meals", "70.00", true),
            item(9, "Idli Sambar", "Breakfast", "40.00", true),
            item(10, "Khaman Dhokla", "Snacks", "35.00", true),
            item(11, "Mango Lassi", "Drinks", "45.00", true),
            item(12, "Gulab Jamun", "Desserts", "30.00", true),
            item(13, "Masala Dosa", "Breakfast", "55.00", true),
            item(14, "Aloo Paratha", "Breakfast", "45.00", true),
            item(15, "Masala Omelette Toast", "Breakfast", "50.00", false),
            item(16, "Veg Puff", "Snacks", "25.00", true),
            item(17, "Steamed Veg Momos", "Snacks", "55.00", true),
            item(18, "Masala Fries", "Snacks", "45.00", true),
            item(19, "Veg Burger", "Snacks", "60.00", true),
            item(20, "Spinach Corn Sandwich", "Snacks", "60.00", true),
            item(21, "Rajma Rice Bowl", "Meals", "75.00", true),
            item(22, "Paneer Tikka Wrap", "Meals", "85.00", true),
            item(23, "Dal Tadka Rice Bowl", "Meals", "70.00", true),
            item(24, "Veg Biryani", "Meals", "80.00", true),
            item(25, "Lemon Iced Tea", "Drinks", "40.00", true),
            item(26, "Fresh Lime Soda", "Drinks", "35.00", true),
            item(27, "Sweet Lassi", "Drinks", "40.00", true),
            item(28, "Chocolate Brownie", "Desserts", "45.00", true),
            item(29, "Fruit Custard", "Desserts", "40.00", true),
            item(30, "Rasmalai", "Desserts", "50.00", true),
            item(31, "Vada Pav", "Snacks", "25.00", true),
            item(32, "Pav Bhaji", "Snacks", "70.00", true),
            item(33, "Medu Vada", "Breakfast", "45.00", true),
            item(34, "Upma", "Breakfast", "35.00", true),
            item(35, "Veg Maggi", "Snacks", "40.00", true),
            item(36, "Chole Bhature", "Meals", "85.00", true),
            item(37, "Veg Fried Rice", "Meals", "70.00", true),
            item(38, "Paneer Butter Masala Bowl", "Meals", "95.00", true),
            item(39, "Filter Coffee", "Drinks", "25.00", true),
            item(40, "Watermelon Juice", "Drinks", "40.00", true),
            item(41, "Rose Falooda", "Desserts", "65.00", true),
            item(42, "Jalebi", "Desserts", "35.00", true),
            item(43, "Quinoa Sprouts Salad", "Healthy", "85.00", true),
            item(44, "Greek Yogurt Parfait", "Healthy", "75.00", true),
            item(45, "Oats Chia Berry Bowl", "Healthy", "70.00", true),
            item(46, "Avocado Multigrain Toast", "Healthy", "90.00", true),
            item(47, "Millet Khichdi Bowl", "Healthy", "80.00", true),
            item(48, "Grilled Paneer Salad Bowl", "Healthy", "95.00", true),
            item(49, "Peanut Butter Banana Smoothie", "Healthy", "65.00", true),
            item(50, "Green Detox Smoothie", "Healthy", "60.00", true),
            item(51, "Grilled Chicken Salad", "Healthy", "110.00", false),
            item(52, "Boiled Egg Avocado Bowl", "Healthy", "95.00", false),
            item(53, "Chicken Tikka Roll", "Rolls", "95.00", false),
            item(54, "Double Egg Roll", "Rolls", "65.00", false),
            item(55, "Chicken Seekh Kebab Roll", "Rolls", "105.00", false),
            item(56, "Crispy Falafel Roll", "Rolls", "80.00", true),
            item(57, "Veg Schezwan Roll", "Rolls", "70.00", true),
            item(58, "Crispy Chicken Burger", "Snacks", "95.00", false),
            item(59, "Steamed Chicken Momos", "Snacks", "75.00", false),
            item(60, "Chicken Biryani", "Meals", "120.00", false),
            item(61, "Butter Chicken Rice Bowl", "Meals", "115.00", false)
    );

    private DatabaseInitializer() {
    }

    public static void initialize(Connection connection) throws SQLException {
        boolean previousAutoCommit = connection.getAutoCommit();
        connection.setAutoCommit(false);
        try {
            try (Statement statement = connection.createStatement()) {
                for (String ddl : SCHEMA_STATEMENTS) {
                    statement.execute(ddl);
                }
            }
            seedMenu(connection);
            connection.commit();
        } catch (SQLException | RuntimeException failure) {
            try {
                connection.rollback();
            } catch (SQLException rollbackFailure) {
                failure.addSuppressed(rollbackFailure);
            }
            throw failure;
        } finally {
            connection.setAutoCommit(previousAutoCommit);
        }
    }

    private static void seedMenu(Connection connection) throws SQLException {
        Set<Long> existingIds = new HashSet<>();
        long maxId = 0;
        try (Statement statement = connection.createStatement();
             ResultSet rows = statement.executeQuery("SELECT id FROM menu_items")) {
            while (rows.next()) {
                long id = rows.getLong("id");
                existingIds.add(id);
                if (id > maxId) {
                    maxId = id;
                }
            }
        }

        String insertSql = "INSERT INTO menu_items (id, name, category, price, veg) VALUES (?, ?, ?, ?, ?)";
        String updateVegSql = "UPDATE menu_items SET veg = ? WHERE id = ? AND name = ? AND veg <> ?";
        boolean inserted = false;
        boolean updatedVeg = false;
        try (PreparedStatement insert = connection.prepareStatement(insertSql);
             PreparedStatement updateVeg = connection.prepareStatement(updateVegSql)) {
            for (SeedMenuItem item : DEFAULT_MENU) {
                if (!existingIds.contains(item.id())) {
                    insert.setLong(1, item.id());
                    insert.setString(2, item.name());
                    insert.setString(3, item.category());
                    insert.setBigDecimal(4, item.price());
                    insert.setBoolean(5, item.veg());
                    insert.addBatch();
                    inserted = true;
                    if (item.id() > maxId) {
                        maxId = item.id();
                    }
                } else {
                    updateVeg.setBoolean(1, item.veg());
                    updateVeg.setLong(2, item.id());
                    updateVeg.setString(3, item.name());
                    updateVeg.setBoolean(4, item.veg());
                    updateVeg.addBatch();
                    updatedVeg = true;
                }
            }
            if (inserted) {
                insert.executeBatch();
            }
            if (updatedVeg) {
                updateVeg.executeBatch();
            }
        }

        if (maxId > 0) {
            try (Statement statement = connection.createStatement()) {
                statement.execute("ALTER TABLE menu_items ALTER COLUMN id RESTART WITH " + (maxId + 1));
            }
        }
    }

    private static SeedMenuItem item(long id, String name, String category, String price, boolean veg) {
        return new SeedMenuItem(id, name, category, new BigDecimal(price), veg);
    }
}
