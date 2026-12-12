# Stage 1: Build Java application
FROM maven:3.9-eclipse-temurin-21 AS build

WORKDIR /app

COPY pom.xml .
COPY src ./src

RUN mvn clean package -DskipTests

# Stage 2: Run application using Tomcat
FROM tomcat:10.1-jdk21-temurin

# Copy generated WAR into Tomcat
COPY --from=build /app/target/campus-canteen.war /usr/local/tomcat/webapps/ROOT.war

# Render uses port 10000 by default
EXPOSE 10000

# Configure Tomcat to use Render's PORT
CMD ["sh", "-c", "sed -i 's/port=\"8080\"/port=\"'${PORT:-10000}'\"/' /usr/local/tomcat/conf/server.xml && catalina.sh run"]
