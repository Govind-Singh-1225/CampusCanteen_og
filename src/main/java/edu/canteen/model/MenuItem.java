package edu.canteen.model;

import java.math.BigDecimal;

public record MenuItem(long id, String name, String category, BigDecimal price, boolean veg) {
}
