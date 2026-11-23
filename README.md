# Campus Canteen Pre-Order and Queue Management

Java course project (25CSE0202). Students can register, browse the menu, place orders, track a token, cancel waiting orders, and review their order history. Staff use a separate queue view to prepare and deliver orders.

After completing the MySQL setup below, double-click **Launch Campus Canteen.cmd** in File Explorer. The launcher starts Tomcat on port 8080 and opens the app in your default browser. Keep MySQL running. If Tomcat needs to start, enter the MySQL password when prompted. On another PC, set `CATALINA_HOME` to the extracted Tomcat 10.1 folder before using the launcher.

## Run on Windows

Install JDK 21 or newer, Maven, MySQL Server 8.0 or newer, and Tomcat 10.1. Set `JAVA_HOME` to the JDK directory before using Maven. [Tomcat and Servlet compatibility](https://tomcat.apache.org/whichversion.html)

1. Open a terminal in this project folder. Start MySQL and sign in as an administrator using `mysql -u root -p`. Run these statements in the MySQL prompt. Replace the example password with your own database password.

   ```sql
   CREATE DATABASE campus_canteen CHARACTER SET utf8mb4;
   CREATE USER 'canteen_app'@'localhost' IDENTIFIED BY 'replace-with-your-own-password';
   GRANT SELECT, INSERT, UPDATE, DELETE ON campus_canteen.* TO 'canteen_app'@'localhost';
   USE campus_canteen;
   SOURCE database/schema.sql
   SOURCE database/seed-menu.sql
   EXIT
   ```

   MySQL resolves `SOURCE` paths from the directory where you launched the client. If your database account is already set up, use its connection details in step 2.

2. Set the application environment variables in PowerShell, then build the WAR.

   ```powershell
   $env:CANTEEN_DB_URL = 'jdbc:mysql://localhost:3306/campus_canteen'
   $env:CANTEEN_DB_USER = 'canteen_app'
   $env:CANTEEN_DB_PASSWORD = 'replace-with-your-own-password'
   mvn package
   ```

3. Create a staff account in the same terminal. The utility prompts for the password and hides what you type.

   ```powershell
   java -cp "target/campus-canteen/WEB-INF/classes;target/campus-canteen/WEB-INF/lib/*" edu.canteen.setup.CreateStaff "Canteen Staff" staff@example.edu
   ```

4. Deploy the WAR and run Tomcat from the same terminal so it inherits the database variables. Replace the example path with your Tomcat installation folder.

   ```powershell
   $env:CATALINA_HOME = 'C:/path/to/apache-tomcat'
   $env:CATALINA_BASE = $env:CATALINA_HOME
   Copy-Item 'target/campus-canteen.war' "$env:CATALINA_BASE/webapps/"
   & "$env:CATALINA_HOME/bin/catalina.bat" run
   ```

5. Open [the Campus Canteen app](http://localhost:8080/campus-canteen/). Register as a student. To demonstrate both roles at once, sign in as staff in a separate browser profile or private window.

## Update an existing installation

From the project folder, sign in to MySQL with `mysql -u root -p`. Run these commands at the `mysql>` prompt to add the new dishes and preserve existing menu entries and orders.

```sql
USE campus_canteen;
SOURCE database/seed-menu.sql
EXIT
```

Stop Tomcat, run `mvn package`, and repeat deployment step 4 from a PowerShell window with the database environment variables set. If the browser still shows the previous layout, press **Ctrl+F5** to reload the page and its assets.

## Backend walkthrough

- `web/` receives JSON requests and enforces sessions, roles and CSRF checks. `service/` handles authentication, checkout validation, server-side prices and allowed status transitions. `dao/` uses JDBC prepared statements to read and write MySQL.
- During checkout, Java reads available items and prices, computes the total with `BigDecimal`, and saves the order and its lines in one transaction. MySQL's generated order ID becomes the display token, such as `CT-000123`.
- The staff queue reads active orders in ascending token order. Staff advance orders through Placed, Preparing, Ready, and Delivered. Students can cancel their own orders while still Placed. The two operations check the current status in the SQL update so only one wins a cancellation-versus-preparation race.
- `src/main/webapp/` contains a single browser entry point with views for both roles. The browser refreshes the order and queue views while signed in and renders the current MySQL-backed status.

## Classroom demo

1. Place a student order with two different items and note the token and total.
2. Open the staff work queue and move the order through Preparing, Ready, and Delivered. Watch the student view update.
3. Place and cancel a second order. Show both completed and cancelled orders in student history.
4. Inspect the saved order and order lines in MySQL and walk through `OrderService.java` and `OrderDao.java`.

```sql
SELECT id, student_id, status, total FROM orders ORDER BY id DESC LIMIT 5;
SELECT order_id, item_name, quantity, unit_price FROM order_items ORDER BY order_id DESC;
```

## JDBC concurrency check

Point the database variables at a dedicated test database created from the same schema and seed scripts. Build the app and run the standalone check.

```powershell
mvn package
java -cp "target/test-classes;target/classes;target/campus-canteen/WEB-INF/lib/*" edu.canteen.OrderConcurrencyTest
```

The check runs simultaneous checkouts, verifies distinct tokens and stored totals, then confirms exactly one update succeeds when cancellation and preparation compete. It cleans up the rows it creates.
