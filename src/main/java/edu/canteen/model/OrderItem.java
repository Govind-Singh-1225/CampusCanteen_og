package edu.canteen.model;

import java.math.BigDecimal;

public record OrderItem(String name, int quantity, BigDecimal unitPrice) {

    public BigDecimal subtotal() {
        return unitPrice.multiply(BigDecimal.valueOf(quantity));
    }
}
