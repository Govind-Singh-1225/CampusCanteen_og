package edu.canteen.dao;

import edu.canteen.config.Database;
import edu.canteen.model.MenuItem;
import edu.canteen.model.StaffMenuItem;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

public final class MenuDao {
    public List<MenuItem> available() throws SQLException {
        String sql = """
                SELECT id, name, category, price, veg
                FROM menu_items
                WHERE available = TRUE
                ORDER BY category, name, id
                """;
        var items = new ArrayList<MenuItem>();
        try (var connection = Database.open();
             var statement = connection.prepareStatement(sql);
             var results = statement.executeQuery()) {
            while (results.next()) {
                items.add(new MenuItem(results.getLong("id"), results.getString("name"),
                        results.getString("category"), results.getBigDecimal("price"),
                        results.getBoolean("veg")));
            }
        }
        return items;
    }

    public List<StaffMenuItem> allForStaff() throws SQLException {
        String sql = """
                SELECT id, name, category, price, available, veg
                FROM menu_items
                ORDER BY category, name, id
                """;
        var items = new ArrayList<StaffMenuItem>();
        try (var connection = Database.open();
             var statement = connection.prepareStatement(sql);
             var results = statement.executeQuery()) {
            while (results.next()) {
                items.add(new StaffMenuItem(results.getLong("id"), results.getString("name"),
                        results.getString("category"), results.getBigDecimal("price"),
                        results.getBoolean("available"), results.getBoolean("veg")));
            }
        }
        return items;
    }

    public Optional<StaffMenuItem> setAvailability(long id, boolean available) throws SQLException {
        String updateSql = "UPDATE menu_items SET available = ? WHERE id = ?";
        String selectSql = "SELECT id, name, category, price, available, veg FROM menu_items WHERE id = ?";
        try (var connection = Database.open()) {
            try (var update = connection.prepareStatement(updateSql)) {
                update.setBoolean(1, available);
                update.setLong(2, id);
                if (update.executeUpdate() != 1) {
                    return Optional.empty();
                }
            }
            try (var select = connection.prepareStatement(selectSql)) {
                select.setLong(1, id);
                try (var results = select.executeQuery()) {
                    if (!results.next()) {
                        return Optional.empty();
                    }
                    return Optional.of(new StaffMenuItem(results.getLong("id"), results.getString("name"),
                            results.getString("category"), results.getBigDecimal("price"),
                            results.getBoolean("available"), results.getBoolean("veg")));
                }
            }
        }
    }
}
