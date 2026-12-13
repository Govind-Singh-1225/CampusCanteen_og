package edu.canteen.model;

import java.math.BigDecimal;
import java.util.List;

public record StaffOrder(long id, String token, OrderStatus status, BigDecimal total,
                         String createdAt, List<OrderItem> items, String studentName,
                         boolean counterOrder, boolean hasPickupPin) {

    public StaffOrder(Order order, String studentName, boolean counterOrder, boolean hasPickupPin) {
        this(order.id(), order.token(), order.status(), order.total(), order.createdAt(),
                order.items(), studentName, counterOrder, hasPickupPin);
    }

    public StaffOrder(Order order, String studentName, boolean counterOrder) {
        this(order, studentName, counterOrder, false);
    }

    public StaffOrder(Order order, String studentName) {
        this(order, studentName, false, false);
    }
}
