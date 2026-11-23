package edu.canteen.model;

import java.math.BigDecimal;
import java.util.List;

public record StaffOrder(long id, String token, OrderStatus status, BigDecimal total,
                         String createdAt, List<OrderItem> items, String studentName) {

    public StaffOrder(Order order, String studentName) {
        this(order.id(), order.token(), order.status(), order.total(), order.createdAt(), order.items(), studentName);
    }
}
