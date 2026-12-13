package edu.canteen.model;

import java.math.BigDecimal;
import java.util.List;

public record Order(long id, String token, OrderStatus status, BigDecimal total,
                    String createdAt, List<OrderItem> items, String pickupPin) {

    public Order {
        items = List.copyOf(items);
    }

    public Order(long id, String token, OrderStatus status, BigDecimal total,
                 String createdAt, List<OrderItem> items) {
        this(id, token, status, total, createdAt, items, null);
    }
}
