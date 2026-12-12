package edu.canteen.web;

import edu.canteen.config.Database;
import edu.canteen.dao.UserDao;
import edu.canteen.service.AuthService;
import jakarta.servlet.ServletContextEvent;
import jakarta.servlet.ServletContextListener;
import jakarta.servlet.annotation.WebListener;
import java.sql.SQLException;

@WebListener
public final class DemoStaffInitializer implements ServletContextListener {
    private static final String DEMO_STAFF_NAME = "Demo Staff";
    private static final String DEMO_STAFF_EMAIL = "demostaff@gmail.com";
    private static final String DEMO_STAFF_PASSWORD = "staffdemo123";

    @Override
    public void contextInitialized(ServletContextEvent event) {
        try {
            Database.initialize();
            UserDao users = new UserDao();
            if (users.findCredentials(DEMO_STAFF_EMAIL) == null) {
                new AuthService().createStaff(DEMO_STAFF_NAME, DEMO_STAFF_EMAIL, DEMO_STAFF_PASSWORD);
            }
        } catch (ApiException | SQLException exception) {
            event.getServletContext().log("Could not initialize embedded database or demo staff account.", exception);
        }
    }

    @Override
    public void contextDestroyed(ServletContextEvent event) {
        Database.shutdown();
    }
}
