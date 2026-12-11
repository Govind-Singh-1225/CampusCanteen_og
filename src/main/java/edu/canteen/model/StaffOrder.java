package edu.canteen.model;

import java.math.BigDecimal;
import java.util.List;

public record StaffOrder(long id, String token, OrderStatus status, BigDecimal total,
                         String createdAt, List<OrderItem> items, String studentName,
                         boolean counterOrder) {

    public StaffOrder(Order order, String studentName, boolean counterOrder) {
        this(order.id(), order.token(), order.status(), order.total(), order.createdAt(),
                order.items(), studentName, counterOrder);
    }

    public StaffOrder(Order order, String studentName) {
        this(order, studentName, false);
    }
}
