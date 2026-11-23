package edu.canteen.dao;

import edu.canteen.config.Database;
import edu.canteen.model.MenuItem;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;

public final class MenuDao {
    public List<MenuItem> available() throws SQLException {
        String sql = """
                SELECT id, name, category, price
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
                        results.getString("category"), results.getBigDecimal("price")));
            }
        }
        return items;
    }
}
