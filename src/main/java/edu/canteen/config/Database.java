package edu.canteen.config;

import com.mysql.cj.jdbc.MysqlDataSource;
import java.sql.Connection;
import java.sql.SQLException;

public final class Database {
    private Database() {
    }

    public static Connection open() throws SQLException {
        var dataSource = new MysqlDataSource();
        dataSource.setURL(required("CANTEEN_DB_URL"));
        dataSource.setUser(required("CANTEEN_DB_USER"));
        dataSource.setPassword(required("CANTEEN_DB_PASSWORD"));
        return dataSource.getConnection();
    }

    private static String required(String variable) throws SQLException {
        String value = System.getenv(variable);
        if (value == null || value.isBlank()) {
            throw new SQLException("Missing environment variable " + variable);
        }
        return value;
    }
}
