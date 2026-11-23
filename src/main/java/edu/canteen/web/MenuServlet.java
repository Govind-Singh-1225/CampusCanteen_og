package edu.canteen.web;

import edu.canteen.dao.MenuDao;
import edu.canteen.model.User.Role;
import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.sql.SQLException;

@WebServlet("/api/menu")
public final class MenuServlet extends ApiServlet {
    private final MenuDao menu = new MenuDao();

    @Override
    Object handle(HttpServletRequest request, HttpServletResponse response) throws SQLException {
        requireMethod(request, response, "GET");
        requireUser(request, Role.STUDENT);
        return menu.available();
    }
}
