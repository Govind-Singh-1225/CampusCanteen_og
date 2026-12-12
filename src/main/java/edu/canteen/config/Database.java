package edu.canteen.config;

import org.h2.jdbcx.JdbcDataSource;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.Driver;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.Enumeration;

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

    /**
     * Closes the embedded H2 database cleanly on webapp shutdown or redeploy so file locks are released.
     */
    public static void shutdown() {
        synchronized (INIT_LOCK) {
            String url = initializedUrl;
            initializedUrl = null;
            if (url != null) {
                try (Connection connection = openRaw(url);
                     Statement statement = connection.createStatement()) {
                    statement.execute("SHUTDOWN");
                } catch (SQLException ignored) {
                    // Database may already be closed during container shutdown.
                }
            }
            deregisterAppDrivers();
        }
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

    private static void deregisterAppDrivers() {
        ClassLoader loader = Database.class.getClassLoader();
        Enumeration<Driver> drivers = DriverManager.getDrivers();
        while (drivers.hasMoreElements()) {
            Driver driver = drivers.nextElement();
            if (driver.getClass().getClassLoader() == loader) {
                try {
                    DriverManager.deregisterDriver(driver);
                } catch (SQLException ignored) {
                    // Ignore deregistration errors on shutdown.
                }
            }
        }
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
        return "jdbc:h2:file:" + normalizedPath + ";AUTO_SERVER=TRUE";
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
