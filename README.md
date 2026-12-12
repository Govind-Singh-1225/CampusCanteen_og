# UniDine · Campus Canteen Pre-Order and Queue Management

Java course project (25CSE0202). Students can register, browse the menu, place orders, track a token, cancel waiting orders, and review their order history. Staff use a separate queue view to prepare and deliver orders.

The entire backend runs in **Java using JDBC** with an embedded pure-Java **H2** database—no external database server or `.sql` setup files are required. On startup, Java automatically creates the tables, seeds the 30 default menu items, and ensures the demo staff account (`demostaff@gmail.com` / `staffdemo123`) exists.

Double-click **Launch Campus Canteen.cmd** in File Explorer to build (if needed), start Tomcat on port 8080, and open the app in your default browser. On another PC, set `CATALINA_HOME` to the extracted Tomcat 10.1 folder before using the launcher.

## Project structure

```text
CampusCanteen_og/
├── Launch Campus Canteen.cmd          # Windows one-click launcher
├── launch-canteen.ps1                 # Builds WAR if missing, starts Tomcat, opens browser
├── pom.xml                            # Maven WAR build (JDK 21, Jakarta Servlet 6, H2, Gson)
└── src/
    ├── main/
    │   ├── java/edu/canteen/
    │   │   ├── config/                # Embedded H2 JDBC configuration & Java schema/seed setup
    │   │   ├── dao/                   # JDBC PreparedStatement data access objects
    │   │   ├── model/                 # Immutable Java record models & order status enum
    │   │   ├── service/               # Auth, PBKDF2 hashing, cart & status transition logic
    │   │   ├── setup/                 # CLI helper (CreateStaff) for adding staff accounts
    │   │   └── web/                   # Jakarta servlets, session/CSRF handling, startup listener
    │   └── webapp/
    │       ├── index.html             # Student portal
    │       ├── staff.html             # Staff portal
    │       ├── assets/                # Images
    │       ├── css/                   # Stylesheets
    │       ├── js/                    # Frontend scripts
    │       └── WEB-INF/               # Deployment descriptor & error page
    └── test/java/edu/canteen/
        └── OrderConcurrencyTest.java  # Standalone JDBC concurrency & race-condition check
```

## Run on Windows

Install JDK 21 or newer, Maven, and Tomcat 10.1. Set `JAVA_HOME` to the JDK directory before using Maven. [Tomcat and Servlet compatibility](https://tomcat.apache.org/whichversion.html)

1. Build the WAR from the project root:

   ```powershell
   mvn package
   ```

2. (Optional) Create an additional staff account. The utility prompts for the password and hides what you type:

   ```powershell
   java -cp "target/campus-canteen/WEB-INF/classes;target/campus-canteen/WEB-INF/lib/*" edu.canteen.setup.CreateStaff "Canteen Staff" staff@example.edu
   ```

3. Deploy the WAR and run Tomcat:

   ```powershell
   $env:CATALINA_HOME = 'C:/path/to/apache-tomcat'
   $env:CATALINA_BASE = $env:CATALINA_HOME
   Copy-Item 'target/campus-canteen.war' "$env:CATALINA_BASE/webapps/"
   & "$env:CATALINA_HOME/bin/catalina.bat" run
   ```

4. Open [UniDine](http://localhost:8080/campus-canteen/). Register as a student, or open `staff.html` in a separate browser profile or private window to demonstrate both roles at once.

By default, data persists in `<user-home>/.unidine/campus_canteen` via embedded H2. You can optionally override the JDBC URL, user, or password using `CANTEEN_DB_URL`, `CANTEEN_DB_USER`, and `CANTEEN_DB_PASSWORD` (or `-Dcanteen.db.url`, `-Dcanteen.db.user`, `-Dcanteen.db.password`).

## Backend walkthrough

- `config/` opens embedded H2 JDBC connections (`Database`) and initializes the schema and 30 menu items directly from Java (`DatabaseInitializer`).
- `web/` receives JSON requests and enforces sessions, roles, and CSRF checks. `DemoStaffInitializer` initializes the database and demo staff account on startup.
- `service/` handles authentication (`PBKDF2WithHmacSHA256`), checkout validation, server-side prices, and allowed status transitions.
- `dao/` uses JDBC `PreparedStatement`s and row-level locking (`FOR UPDATE`) to read and write orders atomically inside transactions.
- During checkout, Java reads available items and prices, computes the total with `BigDecimal`, and saves the order and its lines in one transaction. The generated order ID becomes the display token, such as `CT-000123`.
- The staff queue reads active orders in ascending token order. Staff advance orders through Placed, Preparing, Ready, and Delivered. Students can cancel their own orders while still Placed. Conditional status updates ensure only one wins a cancellation-versus-preparation race.

## JDBC concurrency check

Build the app and run the standalone concurrency check against an isolated in-memory H2 database:

```powershell
mvn test-compile package
java -Dcanteen.db.url="jdbc:h2:mem:concurrency_test;DB_CLOSE_DELAY=-1" -cp "target/test-classes;target/classes;target/campus-canteen/WEB-INF/lib/*" edu.canteen.OrderConcurrencyTest
```

The check runs simultaneous checkouts, verifies distinct tokens and stored totals, and confirms exactly one update succeeds when cancellation and preparation compete.
