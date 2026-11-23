package edu.canteen.model;

import java.math.BigDecimal;
import java.util.List;

public record Order(long id, String token, OrderStatus status, BigDecimal total,
                    String createdAt, List<OrderItem> items) {

    public Order {
        items = List.copyOf(items);
    }
}
