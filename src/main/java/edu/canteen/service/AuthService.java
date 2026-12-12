package edu.canteen.service;

import edu.canteen.dao.UserDao;
import edu.canteen.dao.UserDao.Credentials;
import edu.canteen.model.User;
import edu.canteen.model.User.Role;
import edu.canteen.web.ApiException;

import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.sql.SQLException;
import java.util.Arrays;
import java.util.Base64;
import java.util.Locale;
import java.util.regex.Pattern;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;

public final class AuthService {
    private static final int ITERATIONS = 600_000;
    private static final int SALT_BYTES = 16;
    private static final int HASH_BYTES = 32;
    private static final int MAX_PASSWORD_LENGTH = 128;
    private static final int H2_DUPLICATE_KEY = 23505;
    private static final String SQLSTATE_UNIQUE_VIOLATION = "23505";
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Pattern EMAIL = Pattern.compile("[^\\s@]+@[^\\s@.]+(?:\\.[^\\s@.]+)+");
    private static final byte[] DUMMY_SALT = new byte[SALT_BYTES];
    private final UserDao users = new UserDao();

    public User register(String name, String email, String password) throws SQLException {
        return createUser(name, email, password, Role.STUDENT);
    }

    public User createStaff(String name, String email, String password) throws SQLException {
        return createUser(name, email, password, Role.STAFF);
    }

    public User login(String email, String password) throws SQLException {
        String normalizedEmail = normalizeEmail(email);
        if (password == null || password.isEmpty() || password.length() > MAX_PASSWORD_LENGTH) {
            throw new ApiException(400, "Enter a password of up to 128 characters.");
        }

        Credentials credentials = users.findCredentials(normalizedEmail);
        if (credentials == null) {
            // Run the same expensive derivation when the account does not exist.
            derive(password, DUMMY_SALT);
        } else if (passwordMatches(password, credentials.passwordHash())) {
            return credentials.user();
        }
        throw new ApiException(401, "Email or password is incorrect.");
    }

    private User createUser(String name, String email, String password, Role role) throws SQLException {
        String cleanName = name == null ? "" : name.strip();
        if (cleanName.isEmpty() || cleanName.length() > 100 || hasControlCharacter(cleanName)) {
            throw new ApiException(400, "Enter a name of 1 to 100 characters.");
        }
        String normalizedEmail = normalizeEmail(email);
        if (password == null || password.length() < 8 || password.length() > MAX_PASSWORD_LENGTH) {
            throw new ApiException(400, "Use a password of 8 to 128 characters.");
        }

        byte[] salt = new byte[SALT_BYTES];
        RANDOM.nextBytes(salt);
        Base64.Encoder encoder = Base64.getEncoder();
        String passwordHash = encoder.encodeToString(salt) + ":" + encoder.encodeToString(derive(password, salt));
        try {
            return users.insert(cleanName, normalizedEmail, passwordHash, role);
        } catch (SQLException exception) {
            if (isUniqueViolation(exception)) {
                throw new ApiException(409, "An account already exists for this email.");
            }
            throw exception;
        }
    }

    private static boolean isUniqueViolation(SQLException exception) {
        return SQLSTATE_UNIQUE_VIOLATION.equals(exception.getSQLState())
                || exception.getErrorCode() == H2_DUPLICATE_KEY;
    }

    private static String normalizeEmail(String email) {
        String normalized = email == null ? "" : email.strip().toLowerCase(Locale.ROOT);
        if (normalized.length() > 254 || hasControlCharacter(normalized) || !EMAIL.matcher(normalized).matches()) {
            throw new ApiException(400, "Enter a valid email address of up to 254 characters.");
        }
        return normalized;
    }

    private static boolean hasControlCharacter(String value) {
        return value.codePoints().anyMatch(Character::isISOControl);
    }

    private static boolean passwordMatches(String password, String storedHash) {
        String[] parts = storedHash.split(":", -1);
        if (parts.length != 2) {
            return false;
        }

        byte[] salt;
        byte[] expected;
        try {
            Base64.Decoder decoder = Base64.getDecoder();
            salt = decoder.decode(parts[0]);
            expected = decoder.decode(parts[1]);
        } catch (IllegalArgumentException exception) {
            return false;
        }
        return salt.length == SALT_BYTES && expected.length == HASH_BYTES
                && MessageDigest.isEqual(derive(password, salt), expected);
    }

    private static byte[] derive(String password, byte[] salt) {
        char[] characters = password.toCharArray();
        PBEKeySpec spec = new PBEKeySpec(characters, salt, ITERATIONS, HASH_BYTES * Byte.SIZE);
        Arrays.fill(characters, '\0');
        try {
            return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
        } catch (GeneralSecurityException exception) {
            throw new IllegalStateException("PBKDF2 is unavailable", exception);
        } finally {
            spec.clearPassword();
        }
    }
}
