codeunit 90100 "Traditional Sales Line Tests"
{
    Subtype = Test;

    var
        Assert: Codeunit "Library Assert";
        Any: Codeunit Any;

    [Test]
    procedure RegularCustomerNoDiscount()
    var
        SalesLine: Record "Sales Line";
        Customer: Record Customer;
        Item: Record Item;
        SalesHeader: Record "Sales Header";
        UnitPrice: Decimal;
        Quantity: Decimal;
        LineDiscount: Decimal;
    begin
        // GIVEN a regular customer and an item with no discounts configured
        CreateCustomer(Customer);
        CreateItem(Item);
        UnitPrice := 100;
        Quantity := 1;
        LineDiscount := 0;

        // WHEN creating a sales order for the customer
        CreateSalesOrder(SalesHeader, SalesLine, Customer."No.", Item."No.", Quantity, UnitPrice);

        // THEN no discount should be applied
        Assert.AreEqual(UnitPrice, SalesLine."Unit Price", 'Unit price should not be discounted');
        Assert.AreEqual(LineDiscount, SalesLine."Line Discount %", 'Line discount % should be 0');
        Assert.AreEqual(Quantity * UnitPrice, SalesLine.Amount, 'Amount calculation incorrect');
    end;

    [Test]
    procedure PreferredCustomerSmallQuantityDiscount()
    var
        SalesLine: Record "Sales Line";
        Customer: Record Customer;
        Item: Record Item;
        SalesHeader: Record "Sales Header";
        UnitPrice: Decimal;
        Quantity: Decimal;
        LineDiscount: Decimal;
    begin
        // GIVEN a preferred customer and an item with a quantity-based discount
        CreateCustomer(Customer);
        Customer."Customer Disc. Group" := 'PREFERRED';
        Customer.Modify();

        CreateItem(Item);
        UnitPrice := 100;
        Quantity := 5;
        LineDiscount := 5; // 5% discount

        // GIVEN a line discount is set up for preferred customers
        SetupLineDiscount('', Item."No.", 'PREFERRED', 0D, Quantity, LineDiscount);

        // WHEN creating a sales order for the preferred customer
        CreateSalesOrder(SalesHeader, SalesLine, Customer."No.", Item."No.", Quantity, UnitPrice);

        // THEN the preferred customer discount should be applied
        Assert.AreEqual(UnitPrice, SalesLine."Unit Price", 'Unit price should remain the same');
        Assert.AreEqual(LineDiscount, SalesLine."Line Discount %", 'Line discount % should be 5%');
        Assert.AreEqual(Quantity * UnitPrice * (1 - LineDiscount / 100), SalesLine.Amount, 'Amount calculation incorrect');
    end;

    [Test]
    procedure RegularCustomerVolumeDiscount()
    var
        SalesLine: Record "Sales Line";
        Customer: Record Customer;
        Item: Record Item;
        SalesHeader: Record "Sales Header";
        UnitPrice: Decimal;
        Quantity: Decimal;
        LineDiscount: Decimal;
    begin
        // GIVEN a regular customer and an item with volume discount
        CreateCustomer(Customer);
        CreateItem(Item);
        UnitPrice := 100;
        Quantity := 20;
        LineDiscount := 10; // 10% discount

        // GIVEN a volume discount is set up for all customers
        SetupLineDiscount('', Item."No.", '', 0D, Quantity, LineDiscount);

        // WHEN creating a sales order with the volume threshold quantity
        CreateSalesOrder(SalesHeader, SalesLine, Customer."No.", Item."No.", Quantity, UnitPrice);

        // THEN the volume discount should be applied
        Assert.AreEqual(UnitPrice, SalesLine."Unit Price", 'Unit price should remain the same');
        Assert.AreEqual(LineDiscount, SalesLine."Line Discount %", 'Line discount % should be 10%');
        Assert.AreEqual(Quantity * UnitPrice * (1 - LineDiscount / 100), SalesLine.Amount, 'Amount calculation incorrect');
    end;

    [Test]
    procedure SpecificCustomerItemDiscount()
    var
        SalesLine: Record "Sales Line";
        Customer: Record Customer;
        Item: Record Item;
        SalesHeader: Record "Sales Header";
        UnitPrice: Decimal;
        Quantity: Decimal;
        LineDiscount: Decimal;
    begin
        // GIVEN a specific customer and item with a customer-specific discount
        CreateCustomer(Customer);
        CreateItem(Item);

        UnitPrice := 100;
        Quantity := 1;
        LineDiscount := 15; // 15% discount

        // GIVEN a customer-specific discount is set up
        SetupLineDiscount(Customer."No.", Item."No.", '', 0D, 0, LineDiscount);

        // WHEN creating a sales order for the specific customer and item
        CreateSalesOrder(SalesHeader, SalesLine, Customer."No.", Item."No.", Quantity, UnitPrice);

        // THEN the customer-specific discount should be applied
        Assert.AreEqual(UnitPrice, SalesLine."Unit Price", 'Unit price should remain the same');
        Assert.AreEqual(LineDiscount, SalesLine."Line Discount %", 'Line discount % should be 15%');
        Assert.AreEqual(Quantity * UnitPrice * (1 - LineDiscount / 100), SalesLine.Amount, 'Amount calculation incorrect');
    end;

    [Test]
    procedure CampaignPeriodDiscount()
    var
        SalesLine: Record "Sales Line";
        Customer: Record Customer;
        Item: Record Item;
        SalesHeader: Record "Sales Header";
        UnitPrice: Decimal;
        Quantity: Decimal;
        LineDiscount: Decimal;
        CampaignStartDate: Date;
    begin
        // GIVEN a regular customer and an item with a campaign period discount
        CreateCustomer(Customer);
        CreateItem(Item);
        UnitPrice := 100;
        Quantity := 1;
        LineDiscount := 20; // 20% discount
        CampaignStartDate := WorkDate();

        // GIVEN a campaign discount is set up starting today
        SetupLineDiscount('', Item."No.", '', CampaignStartDate, 0, LineDiscount);

        // WHEN creating a sales order during the campaign period
        CreateSalesOrder(SalesHeader, SalesLine, Customer."No.", Item."No.", Quantity, UnitPrice);

        // THEN the campaign discount should be applied
        Assert.AreEqual(UnitPrice, SalesLine."Unit Price", 'Unit price should remain the same');
        Assert.AreEqual(LineDiscount, SalesLine."Line Discount %", 'Line discount % should be 20%');
        Assert.AreEqual(Quantity * UnitPrice * (1 - LineDiscount / 100), SalesLine.Amount, 'Amount calculation incorrect');
    end;

    local procedure CreateSalesOrder(var SalesHeader: Record "Sales Header"; var SalesLine: Record "Sales Line"; CustomerNo: Code[20]; ItemNo: Code[20]; Quantity: Decimal; UnitPrice: Decimal)
    begin
        SalesHeader.Init();
        SalesHeader."Document Type" := SalesHeader."Document Type"::Order;
        SalesHeader."No." := Any.AlphanumericText(20);
        SalesHeader.Validate("Sell-to Customer No.", CustomerNo);
        SalesHeader.Validate("Bill-to Customer No.", CustomerNo);
        SalesHeader.Insert(true);

        SalesLine.Init();
        SalesLine.InitHeaderDefaults(SalesHeader);
        SalesLine."Document Type" := SalesHeader."Document Type";
        SalesLine."Document No." := SalesHeader."No.";
        SalesLine."Line No." := 10000;
        SalesLine.Type := SalesLine.Type::Item;
        SalesLine.Validate("No.", ItemNo);
        SalesLine.Validate(Quantity, Quantity);
        SalesLine.Validate("Unit Price", UnitPrice);
        SalesLine.Insert(true);
    end;

    local procedure SetupLineDiscount(CustomerNo: Code[20]; ItemNo: Code[20]; CustomerDiscGroup: Code[20]; StartingDate: Date; MinQty: Decimal; DiscountPct: Decimal)
    var
#pragma warning disable AL0432
        SalesLineDiscount: Record "Sales Line Discount";
#pragma warning restore AL0432
    begin
        SalesLineDiscount.Init();
        SalesLineDiscount.Type := SalesLineDiscount.Type::Item;
        SalesLineDiscount.Code := ItemNo;

        case true of
            CustomerNo <> '':
                begin
                    SalesLineDiscount."Sales Type" := SalesLineDiscount."Sales Type"::Customer;
                    SalesLineDiscount."Sales Code" := CustomerNo;
                end;
            CustomerDiscGroup <> '':
                begin
                    SalesLineDiscount."Sales Type" := SalesLineDiscount."Sales Type"::"Customer Disc. Group";
                    SalesLineDiscount."Sales Code" := CustomerDiscGroup;
                end;
            else begin
                SalesLineDiscount."Sales Type" := SalesLineDiscount."Sales Type"::"All Customers";
                SalesLineDiscount."Sales Code" := '';
            end;
        end;

        SalesLineDiscount."Starting Date" := StartingDate;
        SalesLineDiscount."Minimum Quantity" := MinQty;
        SalesLineDiscount."Line Discount %" := DiscountPct;
        if not SalesLineDiscount.Insert(false) then
            SalesLineDiscount.Modify(false);
    end;

#pragma warning disable AA0139
    local procedure CreateCustomer(var Customer: Record Customer)
    begin
        Customer.Init();
        Customer."No." := Any.AlphanumericText(20);
        Customer.Name := 'Test Customer';
        Customer."Customer Posting Group" := 'DOMESTIC';
        Customer.Insert(true);
    end;

    local procedure CreateItem(var Item: Record Item)
    begin
        Item.Init();
        Item."No." := Any.AlphanumericText(20);
        Item.Description := 'Test Item';
        Item."Gen. Prod. Posting Group" := 'RETAIL';
        Item."Inventory Posting Group" := 'FINISHED';
        Item.Insert(true);
    end;
#pragma warning restore AA0139
}