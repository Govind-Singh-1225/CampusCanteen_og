package edu.canteen.setup;

import edu.canteen.model.User;
import edu.canteen.service.AuthService;
import edu.canteen.web.ApiException;

import java.io.Console;
import java.sql.SQLException;
import java.util.Arrays;

public final class CreateStaff {
    private CreateStaff() {}

    public static void main(String[] args) {
        if (args.length != 2) {
            System.err.println("Usage: CreateStaff \"Staff Name\" staff@example.edu");
            System.exit(1);
        }
        Console console = System.console();
        if (console == null) {
            System.err.println("Run CreateStaff from an interactive terminal to enter the password securely.");
            System.exit(1);
        }

        char[] password = console.readPassword("Staff password (8 to 128 characters): ");
        if (password == null) {
            System.err.println("Password entry ended before a password was supplied.");
            System.exit(1);
        }

        int exitCode = 0;
        try {
            User user = new AuthService().createStaff(args[0], args[1], new String(password));
            console.printf("Created staff account %s (ID %d).%n", user.name(), user.id());
        } catch (ApiException exception) {
            System.err.println(exception.getMessage());
            exitCode = 1;
        } catch (SQLException exception) {
            System.err.println("Database error. Check the CANTEEN_DB_* settings and that the schema is installed.");
            exitCode = 1;
        } finally {
            Arrays.fill(password, '\0');
        }
        if (exitCode != 0) {
            System.exit(exitCode);
        }
    }
}
