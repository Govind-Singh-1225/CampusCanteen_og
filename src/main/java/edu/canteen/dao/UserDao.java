package edu.canteen.dao;

import edu.canteen.config.Database;
import edu.canteen.model.User;
import edu.canteen.model.User.Role;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;

public final class UserDao {
    public record Credentials(User user, String passwordHash) {}
    public record StudentSummary(long id, String name, String email) {}

    public User insert(String name, String email, String passwordHash, Role role) throws SQLException {
        String sql = "INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)";
        try (Connection connection = Database.open();
             PreparedStatement statement = connection.prepareStatement(sql, Statement.RETURN_GENERATED_KEYS)) {
            statement.setString(1, name);
            statement.setString(2, email);
            statement.setString(3, passwordHash);
            statement.setString(4, role.name());
            statement.executeUpdate();
            try (ResultSet keys = statement.getGeneratedKeys()) {
                if (!keys.next()) {
                    throw new SQLException("User insert did not return a generated ID");
                }
                return new User(keys.getLong(1), name, role);
            }
        }
    }

    public Credentials findCredentials(String email) throws SQLException {
        String sql = "SELECT id, name, password_hash, role FROM users WHERE email = ?";
        try (Connection connection = Database.open();
             PreparedStatement statement = connection.prepareStatement(sql)) {
            statement.setString(1, email);
            try (ResultSet result = statement.executeQuery()) {
                if (!result.next()) {
                    return null;
                }
                User user = new User(result.getLong("id"), result.getString("name"),
                        Role.valueOf(result.getString("role")));
                return new Credentials(user, result.getString("password_hash"));
            }
        }
    }

    public Optional<User> findStudentByEmail(Connection connection, String email) throws SQLException {
        String sql = "SELECT id, name, role FROM users WHERE email = ? AND role = 'STUDENT'";
        try (PreparedStatement statement = connection.prepareStatement(sql)) {
            statement.setString(1, email);
            try (ResultSet result = statement.executeQuery()) {
                if (!result.next()) {
                    return Optional.empty();
                }
                return Optional.of(new User(result.getLong("id"), result.getString("name"),
                        Role.valueOf(result.getString("role"))));
            }
        }
    }

    public List<StudentSummary> searchStudents(String query) throws SQLException {
        String clean = query == null ? "" : query.strip().toLowerCase(Locale.ROOT);
        String escaped = clean.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
        String pattern = "%" + escaped + "%";
        String sql = clean.isEmpty()
                ? "SELECT id, name, email FROM users WHERE role = 'STUDENT' ORDER BY name, id LIMIT 12"
                : """
                  SELECT id, name, email
                  FROM users
                  WHERE role = 'STUDENT'
                    AND (LOWER(name) LIKE ? ESCAPE '\\\\' OR LOWER(email) LIKE ? ESCAPE '\\\\')
                  ORDER BY name, id
                  LIMIT 12
                  """;
        var students = new ArrayList<StudentSummary>();
        try (Connection connection = Database.open();
             PreparedStatement statement = connection.prepareStatement(sql)) {
            if (!clean.isEmpty()) {
                statement.setString(1, pattern);
                statement.setString(2, pattern);
            }
            try (ResultSet result = statement.executeQuery()) {
                while (result.next()) {
                    students.add(new StudentSummary(result.getLong("id"),
                            result.getString("name"), result.getString("email")));
                }
            }
        }
        return students;
    }
}
