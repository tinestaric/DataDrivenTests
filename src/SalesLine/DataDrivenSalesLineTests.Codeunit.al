#pragma warning disable AA0217
#pragma warning disable AA0139
codeunit 90106 "DataDriven Sales Line Tests"
{
    Subtype = Test;

    var
        Assert: Codeunit "Library Assert";
        Any: Codeunit Any;

    [Test]
    procedure TestSalesLineDiscountScenario()
    var
        SalesLine: Record "Sales Line";
        SalesHeader: Record "Sales Header";
        Customer: Record Customer;
        Item: Record Item;
        TestInput: Codeunit "Test Input";
        CustomerNo: Code[20];
        CustomerDiscGroup: Code[20];
        UnitPrice: Decimal;
        Quantity: Decimal;
        LineDiscount: Decimal;
        MinQty: Decimal;
        StartDate: Date;
        ExpectedDisc: Decimal;
        ExpectedAmount: Decimal;
        Scenario: Text;
    begin
        // GIVEN test data from the YAML file
        Scenario := TestInput.GetTestInput().Element('scenario').ValueAsText();
        CustomerNo := GetOptionalTextFromTestInput('customerNo');
        CustomerDiscGroup := GetOptionalTextFromTestInput('customerDiscGroup');
        UnitPrice := TestInput.GetTestInput().Element('unitPrice').ValueAsDecimal();
        Quantity := TestInput.GetTestInput().Element('quantity').ValueAsDecimal();
        LineDiscount := TestInput.GetTestInput().Element('lineDiscount').ValueAsDecimal();
        MinQty := TestInput.GetTestInput().Element('minQuantity').ValueAsDecimal();
        StartDate := GetDate(GetOptionalTextFromTestInput('startDate'));
        ExpectedDisc := TestInput.GetTestInput().Element('expectedDiscountPct').ValueAsDecimal();
        ExpectedAmount := TestInput.GetTestInput().Element('expectedAmount').ValueAsDecimal();

        // GIVEN the customer and item are created with the specified configuration
        CreateCustomerAndItem(Customer, CustomerNo, CustomerDiscGroup, Item);

        // GIVEN the discount is configured according to the test parameters
        SetupLineDiscount(CustomerNo, Item."No.", CustomerDiscGroup, StartDate, MinQty, LineDiscount);

        // WHEN creating a sales order with the test parameters
        CreateSalesOrder(SalesHeader, SalesLine, Customer."No.", Item."No.", Quantity, UnitPrice);

        // THEN the correct discount and amount should be applied
        Assert.AreEqual(ExpectedDisc, SalesLine."Line Discount %", StrSubstNo('Scenario %1: Incorrect discount percentage', Scenario));
        Assert.AreEqual(ExpectedAmount, SalesLine.Amount, StrSubstNo('Scenario %1: Incorrect amount', Scenario));
    end;

    local procedure CreateCustomerAndItem(var Customer: Record Customer; CustomerNo: Code[20]; CustomerDiscGroup: Code[20]; var Item: Record Item)
    begin
        // Create or get customer
        if CustomerNo = '' then
            CustomerNo := Any.AlphanumericText(20);

        if not Customer.Get(CustomerNo) then begin
            Customer.Init();
            Customer."No." := CustomerNo;
            Customer.Name := 'Test Customer';
            Customer."Customer Posting Group" := 'DOMESTIC';
            Customer.Insert(true);
        end;

        // Set customer discount group if specified
        if CustomerDiscGroup <> '' then begin
            Customer."Customer Disc. Group" := CustomerDiscGroup;
            Customer.Modify(false);
        end;

        // Create item
        Item.Init();
        Item."No." := Any.AlphanumericText(20);
        Item.Description := 'Test Item';
        Item."Gen. Prod. Posting Group" := 'RETAIL';
        Item."Inventory Posting Group" := 'FINISHED';
        Item.Insert(true);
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

    local procedure GetOptionalTextFromTestInput(ElementName: Text): Text
    var
        TestInput: Codeunit "Test Input";
        TestElement: Codeunit "Test Input Json";
    begin
        TestElement := TestInput.GetTestInput().Element(ElementName);
        if not TestElement.ElementValue().IsNull() then
            exit(TestElement.ValueAsText());
        exit('');
    end;

    local procedure GetDate(StartDateValue: Text) StartDate: Date
    begin
        if (StartDateValue <> '') then begin
            if StartDateValue = 'TODAY' then
                StartDate := WorkDate()
            else
                Evaluate(StartDate, StartDateValue);
        end else
            StartDate := 0D;
    end;
}
#pragma warning restore AA0217
#pragma warning restore AA0139