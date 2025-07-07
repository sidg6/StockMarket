import axios from 'axios';
import React, { useEffect, useState } from 'react';
import './index.css'

const IpoList = () => {

    const [ipoData, setIpoData] = useState([]);
    // const [gmpData, setGmpData] = useState([]);

    useEffect(() => {
        const fetchData = async () => {
            const response = await axios.get('https://webnodejs.chittorgarh.com/cloud/report/data-read/82/1/7/2025/2025-26/0/sme/0?search=&v=00-41');
            console.log('response ', response?.data?.reportTableData)
            if (response?.status === 200 && response?.data?.totalRecords > 0) {
                setIpoData(response?.data?.reportTableData);
            }

            // const gmpDataResponse = await axios.get('https://webnodejs.investorgain.com/cloud/report/data-read/331/1/7/2025/2025-26/0/all?search=&v=03-49');
            // if (response?.status === 200 && response?.data?.totalRecords > 0) {
            //     setGmpData(response?.data?.reportTableData);
            // }
        }
        fetchData();
    }, []);

    return (
        <div class="table-wrapper">
            <div class="table">
                <div class="table-header">
                    <div class="table-cell header-cell first-column">Company</div>
                    <div class="table-cell header-cell">Imp Dates</div>
                    <div class="table-cell header-cell">Lot Price</div>
                    <div class="table-cell header-cell">Total Issue Amount</div>
                    <div class="table-cell header-cell">Lead Manager</div>
                    <div class="table-cell header-cell">GMP</div>
                    <div class="table-cell header-cell">Expected Listing Price</div>
                    <div class="table-cell header-cell">listing Price</div>
                </div>
                {
                    ipoData.map(details => {
                        return <div class="table-row">
                            <div class="table-cell first-column" dangerouslySetInnerHTML={{ __html: details['Company'] }}></div>
                            <div class="table-cell">
                                <p className='makeFlex column'>
                                    <span><b>Open: - </b>{details['Opening Date']} </span>
                                    <span><b>Close: - </b>{details['Closing Date']}</span>
                                    <span><b>List: - </b>{details['Listing Date']}</span>
                                </p>

                            </div>
                            <div class="table-cell">{details['Issue Price (Rs.)']}</div>
                            <div class="table-cell">Data 3</div>
                            <div class="table-cell" dangerouslySetInnerHTML={{__html:details['Lead Manager']}}></div>
                            <div class="table-cell">Data 5</div>
                            <div class="table-cell">Data 6</div>
                            <div class="table-cell">Data 7</div>
                        </div>

                    })
                }
            </div>
        </div>
    )
}

export default IpoList;