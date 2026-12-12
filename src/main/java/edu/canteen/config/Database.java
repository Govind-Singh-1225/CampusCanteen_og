package edu.canteen.config;

import org.h2.jdbcx.JdbcDataSource;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.SQLException;

/**
 * Provides embedded H2 JDBC connections and ensures the database schema is initialized.
 */
public final class Database {
    private static final Object INIT_LOCK = new Object();
    private static volatile String initializedUrl;

    private Database() {
    }

    public static void initialize() throws SQLException {
        ensureInitialized(resolveUrl());
    }

    public static Connection open() throws SQLException {
        String url = resolveUrl();
        ensureInitialized(url);
        return openRaw(url);
    }

    private static void ensureInitialized(String url) throws SQLException {
        if (url.equals(initializedUrl)) {
            return;
        }
        synchronized (INIT_LOCK) {
            if (url.equals(initializedUrl)) {
                return;
            }
            try (Connection connection = openRaw(url)) {
                DatabaseInitializer.initialize(connection);
            }
            initializedUrl = url;
        }
    }

    private static Connection openRaw(String url) throws SQLException {
        var dataSource = new JdbcDataSource();
        dataSource.setURL(url);
        dataSource.setUser(setting("canteen.db.user", "CANTEEN_DB_USER", "sa"));
        dataSource.setPassword(setting("canteen.db.password", "CANTEEN_DB_PASSWORD", ""));
        return dataSource.getConnection();
    }

    private static String resolveUrl() {
        String configured = setting("canteen.db.url", "CANTEEN_DB_URL", null);
        if (configured != null) {
            return configured;
        }
        Path dbFile = Path.of(System.getProperty("user.home"), ".unidine", "campus_canteen")
                .toAbsolutePath()
                .normalize();
        String normalizedPath = dbFile.toString().replace('\\', '/');
        return "jdbc:h2:file:" + normalizedPath + ";DB_CLOSE_DELAY=-1";
    }

    private static String setting(String property, String envVar, String fallback) {
        String prop = System.getProperty(property);
        if (prop != null && !prop.isBlank()) {
            return prop.strip();
        }
        String env = System.getenv(envVar);
        if (env != null && !env.isBlank()) {
            return env.strip();
        }
        return fallback;
    }
}
