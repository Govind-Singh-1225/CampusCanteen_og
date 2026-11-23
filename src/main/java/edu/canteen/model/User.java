package edu.canteen.model;

public record User(long id, String name, Role role) {
    public enum Role {
        STUDENT,
        STAFF
    }
}
